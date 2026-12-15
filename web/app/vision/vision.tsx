"use client";
// Bodi Vision on the website. /vision/app.js handles the camera and on-device focus detection.
// Check-ins go to the extension through the site bridge or directly to the browser's Bodi workspace.
import Image from "next/image";
import { useEffect, useRef } from "react";
import { AppShell, PageSkeleton } from "../app-shell";
import { useLive } from "../app-client";
import AskPhoto from "./ask-photo";
import "./vision.css";

let mounts = 0;

export default function Vision() {
  const { me } = useLive(5000);
  const video = useRef<HTMLVideoElement>(null);
  const ready = !!me;
  useEffect(() => {
    if (!ready) return;
    // A fresh copy of the script for each visit, so it binds to this page's elements. Started on the
    // next tick so a mount that is immediately undone (React dev checks) never loads a second copy.
    let script: HTMLScriptElement | null = null;
    const timer = setTimeout(() => {
      script = Object.assign(document.createElement("script"), { type: "module", src: `/vision/app.js?m=${++mounts}` });
      document.body.append(script);
    }, 0);
    return () => { clearTimeout(timer); if (script) { dispatchEvent(new Event("bodi-vision-unmount")); script.remove(); } };
  }, [ready]);
  if (!me) return <AppShell me={me}><PageSkeleton kind="vision" label="Loading Bodi Vision" /></AppShell>;
  return (
    <AppShell me={me} wide>
      <div className="vision">
        <header className="vision-head">
          <p className="eyebrow">Bodi Vision</p>
          <h1>Keep your phone out of your focus.</h1>
          <p className="start-hint">Bodi watches for your phone and your head dropping. Live focus detection runs on this device.</p>
        </header>
        <div className="vision-grid">
          <section className="vision-main">
            <div className="stage" id="stage">
              <video id="video" ref={video} playsInline muted />
              <canvas id="overlay" />
              <div className="placeholder" id="placeholder">
                <Image src="/bodi/mood/mood-peek-256.webp" alt="" width={110} height={110} />
                <p><b>Camera is off.</b> Turn it on, then follow the dot for about 15 seconds so Bodi learns how you look at your screen.</p>
              </div>
              <div className="vpill" id="statePill" data-state="inactive"><span className="dot" /><span id="stateText">Inactive</span></div>
              <div className="fps num" id="fps" />
            </div>

            <div className="vision-controls">
              <button className="btn-main" id="startBtn">Turn on camera</button>
              <button className="btn-quiet" id="pauseBtn" hidden>Pause</button>
              <button className="btn-quiet" id="resumeBtn" hidden>Resume</button>
              <button className="btn-quiet" id="calibrateBtn" hidden>Calibrate</button>
              <button className="btn-quiet btn-danger" id="stopBtn" hidden>Stop and turn camera off</button>
            </div>
            <p className="start-hint" id="statusLine">Live focus detection stays on this device.</p>
            <p className="sendline" id="sendLine" hidden role="status" />

            <div className="nudge panel" id="nudge" hidden role="status">
              <Image src="/bodi/mood/mood-watch-256.webp" alt="" width={60} height={60} />
              <div>
                <b>Quick check-in</b>
                <p id="nudgeText">Ready to get back to your task?</p>
                <div className="row">
                  <button className="btn-main" id="nudgeOk">Back to it</button>
                  <button className="btn-quiet" id="nudgeWork">That was work</button>
                </div>
              </div>
            </div>

            <div className="panel verror" id="errorCard" hidden>
              <b id="errorTitle">Camera problem</b>
              <p id="errorBody" />
              <button className="btn-quiet" id="retryBtn">Try again</button>
            </div>

            <AskPhoto video={video} />

            <div className="vstatus panel" id="statusCard" data-status="off" role="status">
              <div className="status-main">
                <span className="status-dot" />
                <div><b id="statusLabel">Camera off</b><span id="statusSub">Turn on the camera, then calibrate so Bodi learns how you look when you’re focused.</span></div>
              </div>
              <div className="meter" title="How much your head and eyes are on the screen"><span>Attention</span><div className="bar"><i id="attnBar" /></div><b className="num" id="attnNum">–</b></div>
              <div className="meter" title="How likely this looks like phone use or your head craned down"><span>Distraction</span><div className="bar warn"><i id="phoneBar" /></div><b className="num" id="phoneNum">–</b></div>
              <div className="meter" title="Progress toward a check-in"><span>Check-in</span><div className="bar"><i id="persist" /></div><b className="num" id="persistNum">–</b></div>
              <p className="start-hint" id="persistText" />
              <p className="tip" id="writeTip"><b>Writing notes?</b> Tilt your laptop lid down a little so the camera sees your hand and the page. Bodi then knows you’re writing and won’t count looking down as distracted.</p>
            </div>
          </section>

          <aside className="vision-side">
            <section className="panel">
              <div className="panel-head"><h2>Live detection</h2></div>
              <dl className="signals">
                <dt>Calibration</dt><dd id="sigCal">Not yet</dd>
                <dt>Head angle (down +)</dt><dd id="sigPitch">–</dd>
                <dt>Head turn</dt><dd id="sigYaw">–</dd>
                <dt>Eyes (down +)</dt><dd id="sigGaze">–</dd>
                <dt>Neck / face drop</dt><dd id="sigNeck">–</dd>
                <dt>Phone seen</dt><dd id="sigPhone">–</dd>
                <dt>In hand</dt><dd id="sigHeld">–</dd>
                <dt>Writing notes</dt><dd id="sigWriting">–</dd>
              </dl>
              <p className="reason" id="sigReason">Waiting for frames.</p>
              <p className="label">Detected objects</p>
              <ul className="objects" id="objects"><li className="muted">Nothing yet.</li></ul>
            </section>

            <section className="panel vision-guide">
              <div className="panel-head"><h2>Get started</h2></div>
              <ol>
                <li><b>Turn on your camera.</b> Sit where you normally work.</li>
                <li><b>Follow the dot.</b> About 15 seconds, right here on this page.</li>
                <li><b>Taking notes by hand?</b> Tilt your lid down a bit so the camera sees your desk and pen.</li>
                <li><b>Keep this tab open.</b> Work in any other tab. With Chrome connected, Bodi nudges you and can text your phone.</li>
              </ol>
            </section>

            <details className="panel vsettings">
              <summary><h2>Preferences</h2></summary>
              <form id="settings">
                <label className="rng">Phone detection threshold <output id="confidenceOut" /><input type="range" name="confidence" min="0.2" max="0.95" step="0.05" /></label>
                <label className="rng">Sensitivity <output id="sensitivityOut" /><input type="range" name="sensitivity" min="1" max="3" step="1" /></label>
                <label className="rng">Sustain before nudge (s) <output id="sustainSecondsOut" /><input type="range" name="sustainSeconds" min="1" max="30" step="0.5" /></label>
                <label className="rng">Camera processing rate <output id="fpsOut" /><input type="range" name="fps" min="1" max="15" step="1" /></label>
                <label className="rng">Cooldown between nudges (s) <output id="cooldownSecondsOut" /><input type="range" name="cooldownSeconds" min="10" max="600" step="10" /></label>
                <label className="toggle"><span><b>Head and eye tracking</b><small>Head angle and where your eyes point, compared with your calibration. No face recognition.</small></span><input type="checkbox" name="useFace" /></label>
                <label className="toggle"><span><b>Pose tracking</b><small>Head, shoulders and wrists, to tell a held phone from one on the desk.</small></span><input type="checkbox" name="usePose" /></label>
                <label className="toggle"><span><b>Hand tracking</b><small>Tells a held phone from one on the desk, and spots a pen so writing isn’t counted.</small></span><input type="checkbox" name="useHands" /></label>
                <label className="toggle"><span><b>Draw landmarks</b><small>Boxes and points on the preview.</small></span><input type="checkbox" name="showLandmarks" /></label>
                <label className="toggle"><span><b>Desktop check-ins</b><small>A gentle nudge when the signal persists.</small></span><input type="checkbox" name="notify" /></label>
                <label className="toggle"><span><b>Allow phone check-ins</b><small>Lets Bodi text your linked phone during a focus block.</small></span><input type="checkbox" name="sendEvents" /></label>
                <button type="button" className="btn-quiet" id="resetSettings">Reset to defaults</button>
              </form>
            </details>

            <section className="panel">
              <div className="panel-head"><h2>Privacy</h2></div>
              <p className="start-hint">Focus detection runs in this tab with MediaPipe. Your calibration stays in this browser, and check-ins share only the type, confidence and duration. When you ask about your work, Bodi sends one photo and your question to ElevenLabs and keeps the answer in this tab.</p>
              <p className="start-hint">Hands-free uses your browser’s speech recognition. The browser may send audio to its speech service. Bodi receives the question as text.</p>
            </section>
          </aside>
        </div>
      </div>

      <div className="calib" id="calib" hidden>
        <div className="calib-dot" id="calibDot" />
        <div className="calib-text" id="calibText">
          <b id="calibTitle">Look at your camera</b>
          <span id="calibSub">Sit the way you normally work.</span>
          <div className="bar"><i id="calibBar" /></div>
          <button className="btn-quiet" id="calibCancel">Cancel</button>
        </div>
      </div>
    </AppShell>
  );
}
