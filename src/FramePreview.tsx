import { BASIC_FRAME, BIO_FRAME, FRAME_DATA, bioFrameSrc } from "./lib/composeCanvas";
import type { Shot } from "./shared/types";

// Example sheets are confined to the menu. Capture and editing always use real shots.
type Props = { frameId: string } & (
  | { selectedShots?: Shot[]; sampleSheet?: never }
  | { selectedShots?: never; sampleSheet: string }
);

/** 인화지 좌표는 합성기와 공유하고 화면에 맞춰 SVG 전체를 확대·축소한다. */
export function FramePreview({ frameId, selectedShots = [], sampleSheet }: Props) {
  const bio = frameId.startsWith("bh_bio");
  const { width, height, slots } = bio ? BIO_FRAME : BASIC_FRAME;
  const { quote, brand, brandText } = BASIC_FRAME;
  const info = FRAME_DATA[frameId] ?? FRAME_DATA.designed_default;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ display: "block" }}
      role="img" aria-label={sampleSheet ? "프레임 예시" : "인쇄 미리보기"}>
      <rect width={width} height={height} fill={bio ? "#fff" : info.bgColor} />
      {slots.map(({ x, y, w, h }, index) => {
        if (sampleSheet) {
          // Each quadrant of the edge-to-edge contact sheet is one pose.
          const left = (index % 2) * 100 + 2;
          const top = Math.floor(index / 2) * 100 + 2;
          return <svg key={index} x={x} y={y} width={w} height={h}
            viewBox={[left, top, 96, 96].join(" ")} overflow="hidden" preserveAspectRatio="xMidYMid slice">
            <image href={sampleSheet} width="200" height="200" preserveAspectRatio="none"/>
          </svg>;
        }
        const photo = selectedShots[index]?.previewUrl;
        return photo ? (
          <image key={index} href={photo} x={x} y={y} width={w} height={h}
            overflow="hidden" preserveAspectRatio="xMidYMid slice" />
        ) : (
          <g key={index}>
            <rect x={x} y={y} width={w} height={h} fill="#edf1f7" />
            <text x={x + w / 2} y={y + h / 2} textAnchor="middle" dominantBaseline="central"
              fill="#8995aa" fontSize={w / 5} fontWeight="600">{index + 1}</text>
          </g>
        );
      })}
      {bio ? (
        <image href={bioFrameSrc(frameId)} width={width} height={height} preserveAspectRatio="none" />
      ) : (
        <g fill={info.textColor} textAnchor="middle" dominantBaseline="central" fontWeight="400" letterSpacing="0">
          {info.quote && <text x={quote.x + quote.w / 2} y={quote.y + quote.h / 2}
            fontFamily="Gowun Dodum, sans-serif" fontSize={quote.fontSize} style={{ whiteSpace: "pre" }}>{info.quote}</text>}
          <text x={brand.x + brand.w / 2} y={brand.y + brand.h / 2}
            fontFamily="Eulyoo1945, serif" fontSize={brand.fontSize}>{brandText}</text>
        </g>
      )}
    </svg>
  );
}
