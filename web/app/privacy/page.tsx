import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "../site-chrome";
import { PolicyHeading, PolicySection as S } from "../policy-parts";

export const metadata: Metadata = { title: "Privacy · Bodi", description: "How Bodi, your saved sessions and the Bodi Chrome extension handle your data." };

export default function Privacy() {
  return (
    <>
      <SiteHeader />
      <main className="site-width policy">
        <PolicyHeading title="Privacy policy" updated="17 December 2026">
          This covers the website bodi-shipmas.vercel.app, the Bodi Chrome extension and texting Bodi.
        </PolicyHeading>
        <div className="policy-body">
          <S title="The short version">
            <p>Bodi keeps what it needs to run your focus sessions and show you your history. Live focus detection runs on your computer. Asking a question about your work in Vision shares one photo with Bodi and its AI provider. Bodi reads a web page only when a focus check or a request you made needs it. We don&apos;t sell data, show ads or use analytics trackers. There are no accounts or passwords. Planner tasks are saved in local storage in this browser until you remove them, delete your data or clear site storage. You can delete everything at any time from <Link className="link" href="/account">Settings</Link>.</p>
          </S>
          <S title="No account needed">
            <p>Bodi doesn&apos;t ask for an email or a password. When you start, we create a private workspace and link it to your browser with a secure, HTTP-only cookie. We store only a hash of that cookie&apos;s token. The cookie lasts up to about a year and renews while you use Bodi. We also store the version and time of the Terms you agreed to and, if you give one, the name Bodi calls you. Clearing this site&apos;s cookies disconnects your browser from the workspace.</p>
          </S>
          <S title="Group Challenges">
            <p>When you create or join a group, its members can see your Bodi name, how many lock-ins you complete after joining and whether you&apos;re focusing. An invite code or link lets someone join the group. Your tasks and browsing activity stay private to your workspace. Deleting your workspace removes your memberships and any groups you created.</p>
          </S>
          <S title="Your session history">
            <p>For each focus session we store the task name you typed, its length, when it started, paused and ended, and the events below (for example &quot;tab drift to youtube.com&quot; or &quot;phone in view for 12 seconds&quot;). This is what powers your dashboard, streaks and stats. It stays until you delete it from Settings. A workspace left unused for about a year, after its browser cookie has expired, may be deleted. Old guest sessions without a workspace are deleted after 24 hours.</p>
          </S>
          <S title="Pages you visit (during a focus block only)">
            <p>To tell a revision video from a random one, the extension reads a page&apos;s title, search query, video channel, first heading and description, and counts scrolling, clicks and key presses (never which keys or what you type). This is judged inside your browser. Only for pages the local rules can&apos;t decide, and only if &quot;Ask Bodi&apos;s AI&quot; is on, the title, search, channel and site name (not the full URL or page content) are sent to Bodi for a verdict. When a page is off task, your history records the domain only. Outside a focus block the page reader does nothing.</p>
          </S>
          <S title="Asking Bodi to do things">
            <p>When you send Bodi a request (from the lock-in chat, the extension or a text), the request goes to Bodi&apos;s servers and its AI provider, which picks actions from a fixed list. To carry it out, Bodi can open tabs, follow links, click buttons, scroll, choose options, press keys and type into search boxes and documents. To decide what to do next, it sends our servers and the AI provider the tab&apos;s title and address, the labels of links, buttons and fields on the page and, when it needs to read the page, that page&apos;s visible text. To find resources you ask for, Bodi can also run a web search on DuckDuckGo (or Bing if that fails) in a background tab and read the results, or briefly open a result page to check it, closing those tabs again straight away. Those searches come from your own browser, like any search you make. When layout or pictures matter, Bodi can also take a screenshot of the tab it is working in (including background tabs) and send that image to our servers and the AI provider for the next step. This happens only for the tabs a request works on, only while it runs, and page contents and screenshots are not stored by Bodi. The AI provider may keep a screenshot with that conversation under its own retention settings. Bodi&apos;s final reply is stored in your history.</p>
            <p>Bodi never types into password, payment or security-code fields and never sends what is in them. It won&apos;t press buy, pay, delete, post or send unless your request asks for exactly that, and closing tabs asks you first. For typing into rich editors, real clicks and scrolls, screenshots and keeping a background tab drawing while it works, Bodi briefly uses Chrome&apos;s debugger connection on that one tab; Chrome shows a bar while it does.</p>
          </S>
          <S title="Camera (Bodi Vision)">
            <p>Off by default. It turns on only after you start it on the Bodi Vision page and allow camera access. Focus detection analyses frames in memory on your computer with MediaPipe and discards them. Bodi measures head angle and eye direction without recognising your identity or emotions. Calibration saves a few angle ranges in your browser. Pause or Stop turns the camera off.</p>
            <p>When you submit a question about your work in Vision, the website captures one camera photo and sends it with your question through Bodi&apos;s servers to ElevenLabs. The photo includes everything visible in the camera frame. Bodi keeps the reply in the open tab and does not save the photo or question to your history. ElevenLabs may retain the photo and question according to the agent&apos;s privacy settings.</p>
            <p>Hands-free mode starts listening only when you turn it on. Your browser may send microphone audio to its speech recognition service. Bodi receives the transcribed question and one photo. Listening stops when you turn off hands-free, pause the camera, or leave the tab. When you request a new diagram without a photo, Bodi sends only your written prompt to ElevenLabs.</p>
          </S>
          <S title="Your phone">
            <p>If you connect a phone, we store the number with your consent so Bodi can text you reminders and you can text it requests. To keep the chat natural, Bodi keeps a short copy (up to 200 characters) of recent texts and replies and may send them to its AI provider to write a reply. Text STOP or press Disconnect to remove the number immediately. We share a one-way keyed hash of your number (never the number) with the Merry Shipmas hackathon so it can count real users.</p>
          </S>
          <S title="Google Drive">
            <p>Google Drive is optional. You choose the individual files Bodi can access in Google’s file picker. Bodi uses that access to find and open files you ask for and, on request, read a short plain-text excerpt from a Google Doc or Slides. Bodi doesn’t edit your files. Bodi’s use of Google data follows the <a className="link" href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including its Limited Use requirements.</p>
            <p>Bodi stores an encrypted Google refresh token with your workspace. When you ask to open a file from Drive, its link is saved with the short-lived command so your paired Chrome can open it. When you ask from a linked phone for file matches or an excerpt, the reply goes through your messaging provider. The Drive lookup itself doesn’t send its results or excerpts to Bodi’s AI providers. Disconnect in Settings to remove the connection or revoke access in your Google Account. Deleting the workspace removes its saved credentials.</p>
          </S>
          <S title="Classroom, Meet, Slack and Discord">
            <p>These optional connections use encrypted credentials stored with your workspace. On request, Bodi looks up published assignments and deadlines in your Classroom classes, Meet links in your primary Google Calendar, public Slack channels you joined and recent messages when you give a channel and keyword, or names of Discord servers you joined. Bodi shares requested result titles with your linked phone through the messaging provider. Slack message text is used only to match a keyword and is never sent to your phone or Bodi’s AI providers.</p>
            <p>These lookups don’t post messages, submit assignments, read Discord conversations or enter meetings. When you ask Bodi to open a link, the link is stored with the command so paired Chrome can open it. Disconnect in Settings or revoke access with the provider. Deleting the workspace removes its saved credentials.</p>
          </S>
          <S title="Who else processes data">
            <p>Bodi runs on Vercel (hosting) and Supabase (database). Requests to the agent go to the AI provider configured at the time: ElevenLabs, Groq or Nebius Token Factory. Texts go through our messaging provider. They process data only to provide the service to us.</p>
          </S>
          <S title="Stored in your browser">
            <p>The extension keeps its pairing token, Vision settings and recent nudges in <code>chrome.storage.local</code>; disconnecting removes the token. The website keeps your workspace cookie and your lock-in chat in the tab.</p>
            <p>During a focus session the extension measures how much of it you spend working, distracted, idle or away. It uses Chrome’s idle state (only whether there was keyboard or mouse input in the last 90 seconds, never what you typed), whether the current tab is blocked, and Bodi Vision’s on-device signals. Bodi receives only the number of seconds in each of those four kinds.</p>
          </S>
          <S title="Your choices">
            <p>You can see your history on the dashboard, change or remove your name, disconnect Chrome or your phone, and delete your data at any time. Deleting permanently removes your workspace, sessions, events and device connections straight away. Questions or requests: open an issue on the project&apos;s GitHub page.</p>
          </S>
          <S title="Not collected">
            <p>Bodi does not receive microphone recordings, browsing history beyond what is described above, keystrokes, contacts, passwords or payment details. No ads, no selling of data, no analytics trackers.</p>
          </S>
          <p className="text-sm text-mut">Bodi is built for Merry Shipmas 2026. See also the <Link className="link" href="/terms">Terms of Service</Link>.</p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
