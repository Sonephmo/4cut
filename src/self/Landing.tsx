import { Icon, Wordmark } from "../Booth";
import { Images } from "lucide-react";
import "./landing.css";

function PrintCollage() {
  return (
    <div className="self-collage" role="img" aria-label="직접 꾸민 네 컷 프레임 예시 네 가지">
      <div className="self-collage__board" aria-hidden="true">
        {[1, 2, 3, 4].map(number => (
          <div key={number} className={`self-print self-print--${number}`}>
            <img src={`/design-assets/self/gallery-${number}.png`} alt="" draggable={false} />
          </div>
        ))}
        <svg className="self-collage__stars" viewBox="0 0 100 112" fill="#ffdb48">
          <path d="M38 4Q40 42 74 50Q40 54 34 94Q31 56 3 48Q32 43 38 4Z" />
          <path d="M82 65Q82 84 99 87Q83 91 81 109Q78 92 65 88Q80 83 82 65Z" />
        </svg>
        <svg className="self-collage__heart" viewBox="0 0 90 85">
          <path fill="#ff9ebc" d="M34 75C12 56 0 40 7 22C12 9 35 7 41 31C61-1 87 20 76 41C68 56 52 64 34 75Z" />
          <path fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"
            d="M37 76C19 58 6 41 13 23C18 10 38 9 43 32C59 2 90 11 79 37C71 55 54 65 39 76" />
        </svg>
      </div>
    </div>
  );
}

export function Landing({ onStart }: { onStart: () => void }) {
  return (
    <section className="self-landing" aria-labelledby="self-landing-title">
      <div className="self-landing__layout">
        <Wordmark />
        <div className="self-landing__copy">
          <h1 id="self-landing-title">
            직접 만드는<br />
            <span>셀프 프레임
              <svg viewBox="0 0 320 24" preserveAspectRatio="none" aria-hidden="true">
                <path d="M1 12Q130-1 317 4L311 10L319 12L301 16Q142 14 5 24L13 18L1 18L8 15Z" fill="#ffe16a" />
              </svg>
            </span>
          </h1>
          <p>태블릿에서 꾸미고, 해솔네컷에서 찍어요.</p>
        </div>
        <PrintCollage />
        <div className="self-landing__actions">
          <button type="button" className="self-landing__start" onClick={onStart}>
            시작하기 <Icon name="arrow" />
          </button>
          <a className="self-landing__board" href="/self/board" aria-label="프레임 모아보기">
            <Images aria-hidden="true" /> 모아보기
          </a>
        </div>
      </div>
    </section>
  );
}
