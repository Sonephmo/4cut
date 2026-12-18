// Small MSVC-ABI bridge compiled against the unmodified official Sony headers.
// Uses Win32 directly so the build does not require Visual Studio on the booth PC.
#include "CameraRemote_SDK.h"
#include "IDeviceCallback.h"

using U32 = unsigned long;
using U64 = unsigned long long;
using Handle = void*;
#define WINAPI __stdcall
#define WINIMPORT extern "C" __declspec(dllimport)
WINIMPORT Handle WINAPI GetStdHandle(U32);
WINIMPORT int WINAPI ReadFile(Handle, void*, U32, U32*, void*);
WINIMPORT int WINAPI WriteFile(Handle, const void*, U32, U32*, void*);
WINIMPORT Handle WINAPI CreateFileW(const wchar_t*, U32, U32, void*, U32, U32, Handle);
WINIMPORT int WINAPI CloseHandle(Handle);
WINIMPORT Handle WINAPI CreateEventW(void*, int, int, const wchar_t*);
WINIMPORT int WINAPI SetEvent(Handle);
WINIMPORT int WINAPI ResetEvent(Handle);
WINIMPORT U32 WINAPI WaitForSingleObject(Handle, U32);
WINIMPORT void WINAPI Sleep(U32);
WINIMPORT void WINAPI ExitProcess(U32);
WINIMPORT Handle WINAPI GetProcessHeap();
WINIMPORT void* WINAPI HeapAlloc(Handle, U32, U64);
WINIMPORT int WINAPI HeapFree(Handle, U32, void*);
WINIMPORT int WINAPI WideCharToMultiByte(unsigned int, U32, const wchar_t*, int, char*, int, const char*, int*);
WINIMPORT int WINAPI MultiByteToWideChar(unsigned int, U32, const char*, int, wchar_t*, int);
static long InterlockedExchange(volatile long* destination, long value) { return __atomic_exchange_n(destination,value,__ATOMIC_SEQ_CST); }

extern "C" void* memset(void* destination, int c, U64 count) { auto d = (unsigned char*)destination; for(U64 i=0;i<count;i++) d[i]=(unsigned char)c; return destination; }
extern "C" void* memcpy(void* destination, const void* source, U64 count) { auto d=(unsigned char*)destination; auto s=(const unsigned char*)source; for(U64 i=0;i<count;i++) d[i]=s[i]; return destination; }
extern "C" int _purecall() { ExitProcess(90); return 0; }

namespace sdk = SCRSDK;
static sdk::CrDeviceHandle device = 0;
static sdk::ICrEnumCameraObjectInfo* cameras = nullptr;
static Handle connectedEvent, downloadEvent;
static volatile long connected = 0;
static volatile long cameraError = 0;
static wchar_t downloaded[4096];
static wchar_t model[128];

static U32 length(const char* s) { U32 n=0; while(s && s[n]) ++n; return n; }
static U32 wlength(const wchar_t* s) { U32 n=0; while(s && s[n]) ++n; return n; }
static bool same(const char* a, const char* b) { U32 i=0; while(a[i] && a[i]==b[i]) ++i; return a[i]==b[i]; }
static void wcopy(wchar_t* to, const wchar_t* from, U32 limit) { U32 i=0; for(;i+1<limit && from[i];i++) to[i]=from[i]; to[i]=0; }
static void toWide(const char* value, wchar_t* output, int size) { MultiByteToWideChar(65001,0,value,-1,output,size); }
static void toUtf8(const wchar_t* value, char* output, int size) { WideCharToMultiByte(65001,0,value,-1,output,size,nullptr,nullptr); }

static void emit(const char* id, bool ok, const char* key, const char* value) {
  char output[16384]; U32 n=0;
  auto append = [&](const char* text) { for(U32 i=0;text[i] && n+1<sizeof(output);i++) output[n++]=text[i]; };
  auto quote = [&](const char* text) {
    append("\"");
    for(U32 i=0;text[i] && n+8<sizeof(output);i++) {
      unsigned char c=(unsigned char)text[i];
      if(c=='"' || c=='\\') { output[n++]='\\'; output[n++]=c; }
      else if(c>=32) output[n++]=c;
    }
    append("\"");
  };
  append("{\"id\":"); quote(id); append(ok?",\"ok\":true,":",\"ok\":false,"); quote(key); append(":"); quote(value); append("}\n");
  U32 written=0; WriteFile(GetStdHandle((U32)-11),output,n,&written,nullptr);
}
static void error(const char* id, const char* context, sdk::CrError code=0) {
  char text[256]; U32 n=0;
  for(U32 i=0;context[i] && n<200;i++) text[n++]=context[i];
  if(code) { text[n++]=':'; text[n++]='0'; text[n++]='x'; for(int i=7;i>=0;i--) text[n++]="0123456789abcdef"[(code>>(i*4))&15]; }
  text[n]=0; emit(id,false,"error",text);
}
static void callbackLog(const char* kind, CrInt32u code) {
  char output[128]; U32 n=0;
  const char prefix[]="[camera-event] ";
  for(U32 i=0;prefix[i];i++) output[n++]=prefix[i];
  for(U32 i=0;kind[i] && n<100;i++) output[n++]=kind[i];
  output[n++]='='; output[n++]='0'; output[n++]='x';
  for(int i=7;i>=0;i--) output[n++]="0123456789abcdef"[(code>>(i*4))&15];
  output[n++]='\n'; U32 written=0; WriteFile(GetStdHandle((U32)-12),output,n,&written,nullptr);
}

class Callback : public sdk::IDeviceCallback {
public:
  void OnConnected(sdk::DeviceConnectionVersioin) override { InterlockedExchange(&connected,1); SetEvent(connectedEvent); }
  void OnDisconnected(CrInt32u code) override { callbackLog("disconnected",code); InterlockedExchange(&connected,0); InterlockedExchange(&cameraError,(long)code); SetEvent(connectedEvent); SetEvent(downloadEvent); }
  void OnError(CrInt32u code) override { callbackLog("error",code); InterlockedExchange(&cameraError,(long)code); SetEvent(connectedEvent); SetEvent(downloadEvent); }
  void OnWarning(CrInt32u code) override { callbackLog("warning",code); }
  void OnWarningExt(CrInt32u code, CrInt32, CrInt32, CrInt32) override { callbackLog("warning-ext",code); }
  void OnCompleteDownload(CrChar* filename, CrInt32u) override {
    U32 n=wlength(filename);
    if(n<4) return;
    wchar_t c=filename[n-1];
    if(c!=L'g' && c!=L'G') return; // Ignore a RAW companion; printing uses original JPEG.
    wcopy(downloaded,filename,4096);
    SetEvent(downloadEvent);
  }
};

// GetSetValueSize is a byte count, not an element count. All startup settings
// below use unsigned enum arrays; never send a value absent from that array.
static U32 settingWidth(sdk::CrDataType type) {
  switch(type) {
    case sdk::CrDataType_UInt8Array: return 1;
    case sdk::CrDataType_UInt16Array: return 2;
    case sdk::CrDataType_UInt32Array: return 4;
    case sdk::CrDataType_UInt64Array: return 8;
    default: return 0;
  }
}
static bool settingAllows(const sdk::CrDeviceProperty& p, CrInt64u value) {
  U32 width=settingWidth(p.GetValueType()), bytes=p.GetSetValueSize();
  auto values=p.GetSetValues();
  if(!width || !values || bytes%width) return false;
  for(U32 offset=0;offset<bytes;offset+=width) {
    CrInt64u candidate=0;
    for(U32 b=0;b<width;b++) candidate|=(CrInt64u)values[offset+b]<<(8*b);
    if(candidate==value) return true;
  }
  return false;
}

static void settingLog(const char* name, const char* phase, CrInt32u code,
                       CrInt64u target, const sdk::CrDeviceProperty* p, sdk::CrError err) {
  char output[4096]; U32 n=0;
  auto append=[&](const char* s) { for(U32 i=0;s[i] && n+1<sizeof(output);i++) output[n++]=s[i]; };
  auto hex=[&](CrInt64u value, int digits) {
    append("0x");
    for(int i=digits-1;i>=0 && n+1<sizeof(output);i--) output[n++]="0123456789abcdef"[(value>>(i*4))&15];
  };
  append("[camera-setting] property="); append(name);
  append(" phase="); append(phase); append(" code="); hex(code,8);
  append(" target="); hex(target,16); append(" sdk="); hex((CrInt32u)err,8);
  if(p) {
    append(" current="); hex(p->GetCurrentValue(),16);
    append(" readable="); append(p->IsGetEnableCurrentValue()?"true":"false");
    append(" writable="); append(p->IsSetEnableCurrentValue()?"true":"false");
    append(" type="); hex(p->GetValueType(),4); append(" allowed=[");
    U32 width=settingWidth(p->GetValueType()), bytes=p->GetSetValueSize();
    auto values=p->GetSetValues();
    for(U32 offset=0, count=0;width && values && offset+width<=bytes && count<64;offset+=width,count++) {
      CrInt64u value=0;
      for(U32 b=0;b<width;b++) value|=(CrInt64u)values[offset+b]<<(8*b);
      if(count) append(","); hex(value,16);
    }
    append("]");
  }
  append("\n"); U32 written=0; WriteFile(GetStdHandle((U32)-12),output,n,&written,nullptr);
}

static bool property(const char* id, const char* name, CrInt32u code, CrInt64u value) {
  bool sent=false;
  const char* phase="GET";
  sdk::CrError lastError=0;
  InterlockedExchange(&cameraError,0);
  // OnConnected does not guarantee every property is already writable.
  // SetDeviceProperty is asynchronous: confirm the camera's readback before
  // touching a dependent setting (especially JPEG compression -> FileType).
  for(U32 attempt=0;attempt<=20;attempt++) {
    sdk::CrDeviceProperty* properties=nullptr; CrInt32 count=0;
    lastError=sdk::GetSelectDeviceProperties(device,1,&code,&properties,&count);
    sdk::CrDeviceProperty* selected=nullptr;
    if(!lastError && properties) for(CrInt32 i=0;i<count;i++) {
      if(properties[i].GetCode()==code) { selected=&properties[i]; break; }
    }
    if(!connected || cameraError) {
      if(!lastError) lastError=(sdk::CrError)cameraError;
      phase="ASYNC_ERROR";
      settingLog(name,phase,code,value,selected,lastError);
      if(properties) sdk::ReleaseDeviceProperties(device,properties);
      break;
    }
    if(lastError) phase="GET";
    else if(!selected) phase="MISSING";
    else if(!selected->IsGetEnableCurrentValue()) phase="READ_DISABLED";
    else if(selected->GetCurrentValue()==value) {
      settingLog(name,sent?"VERIFIED":"ALREADY_SET",code,value,selected,0);
      sdk::ReleaseDeviceProperties(device,properties);
      return true;
    } else if(sent) phase="WAIT_READBACK";
    else if(!selected->IsSetEnableCurrentValue()) phase="WRITE_DISABLED";
    else if(!settingAllows(*selected,value)) phase="TARGET_NOT_LISTED";
    else {
      settingLog(name,"SET",code,value,selected,0);
      selected->SetCurrentValue(value);
      lastError=sdk::SetDeviceProperty(device,selected);
      if(lastError) {
        phase="SET";
        settingLog(name,phase,code,value,selected,lastError);
        sdk::ReleaseDeviceProperties(device,properties);
        break; // Do not blindly repeat a rejected write.
      }
      sent=true; phase="WAIT_READBACK";
    }
    if(attempt==0 || attempt==20) settingLog(name,phase,code,value,selected,lastError);
    if(properties) sdk::ReleaseDeviceProperties(device,properties);
    if(attempt<20) Sleep(250);
  }
  char context[200]; U32 n=0;
  auto append=[&](const char* text) { for(U32 i=0;text[i] && n+1<sizeof(context);i++) context[n++]=text[i]; };
  append("CAMERA_JPEG_SETTINGS_FAILED:"); append(name); append(":"); append(phase); context[n]=0;
  error(id,context,lastError);
  return false;
}

static void disconnect() {
  if(device) { sdk::Disconnect(device); sdk::ReleaseDevice(device); device=0; }
  if(cameras) { cameras->Release(); cameras=nullptr; }
  InterlockedExchange(&connected,0);
}

static void connectCamera(const char* id, Callback* callback) {
  if(connected && device) { char name[512]; toUtf8(model,name,512); emit(id,true,"model",name); return; }
  disconnect(); ResetEvent(connectedEvent); InterlockedExchange(&cameraError,0);
  auto err=sdk::EnumCameraObjects(&cameras,3);
  if(err) { error(id,"CAMERA_ENUMERATION_FAILED",err); return; }
  const sdk::ICrCameraObjectInfo* selected=nullptr;
  for(CrInt32u i=0;cameras && i<cameras->GetCount();i++) {
    auto candidate=cameras->GetCameraObjectInfo(i);
    char candidateModel[256], connection[256];
    toUtf8(candidate->GetModel(),candidateModel,256);
    toUtf8(candidate->GetConnectionTypeName(),connection,256);
    if(same(candidateModel,"ILCE-7M4") && same(connection,"USB")) { selected=candidate; break; }
  }
  if(!selected) { error(id,"SONY_A7IV_USB_NOT_FOUND: Select Remote Shooting on camera and check Sony USB driver"); return; }
  wcopy(model,selected->GetModel(),128);
  err=sdk::Connect(const_cast<sdk::ICrCameraObjectInfo*>(selected),callback,&device,sdk::CrSdkControlMode_Remote,sdk::CrReconnecting_OFF);
  if(err || WaitForSingleObject(connectedEvent,15000)!=0 || !connected) { error(id,"CAMERA_CONNECT_FAILED",err?err:(sdk::CrError)cameraError); disconnect(); return; }
  // Get full-sized JPEG files. Original bytes are never mirrored or cropped here.
  struct Setting { const char* name; CrInt32u code; CrInt64u value; };
  const Setting settings[]={
    {"PriorityKeySettings",sdk::CrDeviceProperty_PriorityKeySettings,sdk::CrPriorityKey_PCRemote},
    {"DriveMode",sdk::CrDeviceProperty_DriveMode,sdk::CrDrive_Single},
    {"StillImageStoreDestination",sdk::CrDeviceProperty_StillImageStoreDestination,sdk::CrStillImageStoreDestination_HostPC},
    {"CompressionFileFormatStill",sdk::CrDeviceProperty_CompressionFileFormatStill,sdk::CrCompressionFileFormat_JPEG},
    {"FileType",sdk::CrDeviceProperty_FileType,sdk::CrFileType_Jpeg},
    {"ImageSize",sdk::CrDeviceProperty_ImageSize,sdk::CrImageSize_L},
    // RemoteSaveImageSize selects between slot sizes during Sort Recording.
    // It is conditional and is not a prerequisite for HostPC JPEG/L capture.
  };
  for(const auto& setting:settings) {
    if(!property(id,setting.name,setting.code,setting.value)) { disconnect(); return; }
  }
  char name[512]; toUtf8(model,name,512); emit(id,true,"model",name);
}

static void capture(const char* id, const char* directory) {
  if(!connected || !device) { error(id,"CAMERA_NOT_CONNECTED"); return; }
  wchar_t folder[4096]; toWide(directory,folder,4096);
  wchar_t prefix[]=L"original_";
  downloaded[0]=0; ResetEvent(downloadEvent); InterlockedExchange(&cameraError,0);
  auto err=sdk::SetSaveInfo(device,folder,prefix,1);
  if(err) { error(id,"CAMERA_SAVE_PATH_FAILED",err); return; }
  err=sdk::SendCommand(device,sdk::CrCommandId_S1andRelease,sdk::CrCommandParam_Down);
  if(err) { error(id,"CAMERA_SHUTTER_FAILED",err); return; }
  // In single-shot drive, keep the half/full press until focus and transfer end.
  U32 waited=WaitForSingleObject(downloadEvent,45000);
  auto up=sdk::SendCommand(device,sdk::CrCommandId_S1andRelease,sdk::CrCommandParam_Up);
  if(up) { error(id,"CAMERA_SHUTTER_RELEASE_UNCERTAIN",up); return; }
  if(waited!=0 || !downloaded[0]) { error(id,"CAMERA_DOWNLOAD_UNCERTAIN",(sdk::CrError)cameraError); return; }
  char file[12000]; toUtf8(downloaded,file,12000); emit(id,true,"file",file);
}

static void liveview(const char* id, const char* destination) {
  if(!connected || !device) { error(id,"CAMERA_NOT_CONNECTED"); return; }
  sdk::CrImageInfo info;
  auto err=sdk::GetLiveViewImageInfo(device,&info);
  U32 size=info.GetBufferSize();
  if(err || size==0 || size>32*1024*1024) { error(id,"CAMERA_LIVEVIEW_NOT_READY",err); return; }
  auto data=(CrInt8u*)HeapAlloc(GetProcessHeap(),0,size);
  if(!data) { error(id,"CAMERA_LIVEVIEW_MEMORY"); return; }
  {
    sdk::CrImageDataBlock block;
    block.SetSize(size); block.SetData(data);
    err=sdk::GetLiveViewImage(device,&block);
    if(!err && block.GetImageSize()>0 && block.GetImageSize()<=size) {
      wchar_t file[4096]; toWide(destination,file,4096);
      auto handle=CreateFileW(file,0x40000000,7,nullptr,2,0x80,nullptr);
      if(handle!=(Handle)-1) {
        U32 written=0;
        bool ok=WriteFile(handle,block.GetImageData(),block.GetImageSize(),&written,nullptr) && written==block.GetImageSize();
        CloseHandle(handle);
        if(ok) emit(id,true,"file",destination); else error(id,"CAMERA_LIVEVIEW_WRITE_FAILED");
      } else error(id,"CAMERA_LIVEVIEW_FILE_FAILED");
    } else error(id,"CAMERA_LIVEVIEW_FAILED",err);
  }
  HeapFree(GetProcessHeap(),0,data);
}

extern "C" void mainCRTStartup() {
  connectedEvent=CreateEventW(nullptr,1,0,nullptr);
  downloadEvent=CreateEventW(nullptr,1,0,nullptr);
  Callback callback;
  if(!sdk::Init(0)) { emit("0",false,"error","SONY_SDK_INIT_FAILED"); ExitProcess(1); }
  char line[16384]; U32 used=0,received=0;
  while(ReadFile(GetStdHandle((U32)-10),line+used,1,&received,nullptr) && received) {
    if(line[used]=='\n') {
      line[used]=0;
      char* id=line; char* command=nullptr; char* argument=nullptr;
      for(U32 i=0;i<used;i++) if(line[i]=='\t') { line[i]=0; if(!command) command=line+i+1; else if(!argument) argument=line+i+1; }
      if(command && same(command,"connect")) connectCamera(id,&callback);
      else if(command && argument && same(command,"capture")) capture(id,argument);
      else if(command && argument && same(command,"liveview")) liveview(id,argument);
      else error(id,"INVALID_CAMERA_COMMAND");
      used=0;
    } else if(used+2<sizeof(line)) ++used;
    else { used=0; error("0","CAMERA_COMMAND_TOO_LONG"); }
  }
  disconnect(); sdk::Release(); CloseHandle(connectedEvent); CloseHandle(downloadEvent); ExitProcess(0);
}
