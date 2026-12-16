import Image from "next/image";

function Avatar() {
  return <Image src="/bodi/brand/brand-app-icon-256.webp" width={80} height={80} alt="" unoptimized />;
}

export function Distractions() {
  return (
    <div className="flyby" aria-hidden="true">
      {["Message", "Play", "Mail", "Heart", "Bell", "Music"].map((icon, i) => (
        <div className={`satellite sat-${i}`} key={icon}>
          <svg viewBox="0 0 48 48" fill="currentColor">
            {i === 0 && <path d="M40 23c0 8-7 14-16 14q-3 0-6-1l-8 3 2-7C2 22 10 9 24 9c9 0 16 6 16 14"/>}
            {i === 1 && <path d="M16 10q0-2 3-1l20 13q3 2 0 4L19 39q-3 1-3-1Z"/>}
            {i === 2 && <path d="M7 14Q7 11 10 11H38Q41 11 41 14L24 25Z M7 17L24 28 41 17V34Q41 37 38 37H10Q7 37 7 34Z"/>}
            {i === 3 && <path d="M24 40C-13 14 14 1 24 15 34 1 61 14 24 40"/>}
            {i === 4 && <path d="M12 25c0-21 24-21 24 0l4 7H8Z M19 35h10a5 5 0 0 1-10 0"/>}
            {i === 5 && <path d="M18 13L37 9V31a6 5 0 1 1-3-4V17L21 20V34a6 5 0 1 1-3-4Z"/>}
          </svg>
          {(i === 0 || i === 2 || i === 4) && <b>{[3, 0, 12, 0, 1][i]}</b>}
        </div>
      ))}
    </div>
  );
}

export function Phone() {
  return (
    <div className="phone-motion" aria-hidden="true">
      <div className="handset">
        <div className="glass">
          <div className="island" />
          <div className="contact"><Avatar />Bodi</div>
          <div className="bubble sent">For my Saturn poster, find sources, draft the text and make art in my image editor. Start a 25 min session.</div>
          <div className="bubble received">On it. I’ll start with the research.</div>
          <div className="compose">Message <span>↑</span></div>
          <div className="swipe" />
        </div>
      </div>
    </div>
  );
}

export function Blocking() {
  return (
    <div className="comparison" aria-hidden="true">
      <div className="lesson">
        <div className="url">youtube.com/watch</div>
        <span className="nucleus"/><strong>Saturn’s rings</strong>
        <small>✓ &nbsp; Fits your project</small>
      </div>
      <div className="shorts">
        <div className="url">youtube.com/shorts</div>
        <Avatar /><strong>Shorts blocked</strong><small>Back to work <span className="arrow-icon arrow-up" aria-hidden="true" /></small>
      </div>
    </div>
  );
}

export function Laptop() {
  return (
    <div className="computer-motion" aria-hidden="true">
      <div className="notebook">
        <div className="lid">
          <div className="display">
            <div className="tabs">
              <i/><i/><i/><span>Poster copy</span><span>Artwork</span><span>Bodi</span>
            </div>
            <div className="workspace">
              <div className="dial"><strong>25:00</strong><span>Focus session</span></div>
              <div className="tasks">
                <div className="mini-print">SATURN</div>
                <strong>Saturn poster</strong>
                <span>Draft saved</span>
                <span>Artwork ready</span>
              </div>
            </div>
          </div>
        </div>
        <div className="keyboard"><div className="keys"/><div className="touchpad"/></div>
      </div>
    </div>
  );
}

export function Tracking() {
  return (
    <div className="tracking" aria-hidden="true">
      <div className="tracker-phone">
        {Array.from({ length: 10 }, (_, i) => (
          <i key={i} style={{ transform: `translateZ(${(i - 10) * .26}cqw)` }} />
        ))}
        <div className="phone-back">
          <div className="phone-edge" />
          <div className="camera-array"><i/><i/><i/></div>
        </div>
      </div>
      <div className="incoming">
        <Avatar />
        <div><b>Bodi</b><p>Put your phone down. Just 8 minutes left on your poster.</p></div>
        <small>now</small>
      </div>
    </div>
  );
}
