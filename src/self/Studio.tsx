import { Landing } from "./Landing";
import { SelfLookup } from "./SelfLookup";
import { Admin } from "./Admin";
import { Editor } from "./Editor";

export function Studio() {
  const home = () => location.assign("/self/");
  switch (location.pathname.replace(/\/$/, "")) {
    case "/self/design": return <Editor onBack={home}/>;
    case "/self/admin": return <Admin/>;
    case "/self/board": return <SelfLookup onBack={home}/>;
    default: return <Landing onStart={() => location.assign("/self/design")}/>;
  }
}
