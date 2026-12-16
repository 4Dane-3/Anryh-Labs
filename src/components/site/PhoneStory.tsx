// The patient's side and the clinic's side, as four drawn phone screens (sample names; sizes follow the screen's width).

/** The clinic's booking page: the surgeon, then a day and a time. */
function BookingPage() {
  return (
    <div className="ph__app-page" role="img" aria-label="A clinic's booking page on a phone: the surgeon's photo, then days and times for a free consultation">
      <div className="ph__who">
        <span className="ph__face" />
        <div>
          <b>your clinic</b>
          <span>your surgeon, your credentials</span>
        </div>
      </div>
      <p className="ph__big">book a free consultation</p>
      <p className="ph__k">pick a day</p>
      <div className="ph__chips">
        <i className="is-on">thu 14</i>
        <i>fri 15</i>
        <i>mon 18</i>
      </div>
      <p className="ph__k">pick a time</p>
      <div className="ph__chips ph__chips--two">
        <i>9:30 am</i>
        <i className="is-on">11:00 am</i>
        <i>1:30 pm</i>
        <i>4:00 pm</i>
      </div>
      <p className="ph__go">book my consultation</p>
    </div>
  );
}

/** Emma on the phone with someone who left their number. */
function EmmaCall() {
  return (
    <div className="ph__app-page ph__app-page--call" role="img" aria-label="Emma, the AI assistant, on a call offering two consultation times">
      <p className="ph__k">your clinic · 0:42</p>
      <p className="ph__big">emma</p>
      <p className="ph__say">hi alex, this is emma, the ai assistant for your clinic. you asked about a free consultation.</p>
      <p className="ph__say ph__say--them">yeah, i’d like to know how it works.</p>
      <p className="ph__say">the surgeon will go through that with you. does thursday at 11 suit you?</p>
      <p className="ph__say ph__say--them">thursday’s good.</p>
    </div>
  );
}

/** The confirmation they get. */
function Booked() {
  return (
    <div className="ph__app-page" role="img" aria-label="A confirmation: the free consultation is booked for Thursday at 11:00 AM, with reminders on">
      <span className="ph__tick" aria-hidden="true">
        ✓
      </span>
      <p className="ph__big">you’re booked</p>
      <p className="ph__card">
        <b>free consultation</b>
        <span>thursday, january 14</span>
        <span>11:00 am · your clinic</span>
      </p>
      <p className="ph__card">
        <b>we’ll remind you</b>
        <span>so you don’t have to remember</span>
      </p>
    </div>
  );
}

/** A lock-screen ping: the morning digest, then a new booking as it comes in. Sample names. */
function Ping() {
  return (
    <div className="ph__ping" role="img" aria-label="Slack notifications on a phone: good morning, you have 2 consultations today, and a new consultation booked">
      <p className="ph__clock">8:00</p>
      <p className="ph__date">thursday, january 14</p>
      <div className="ph__note">
        <span className="ph__app">#</span>
        <div>
          <p className="ph__nh">
            <b>slack</b>
            <span>now</span>
          </p>
          <p className="ph__nt">Good morning</p>
          <p className="ph__nb">You have 2 consultations today: 11:00 AM Alex R. · 1:30 PM Sam L.</p>
        </div>
      </div>
      <div className="ph__note ph__note--b">
        <span className="ph__app">#</span>
        <div>
          <p className="ph__nh">
            <b>slack</b>
            <span>2m ago</span>
          </p>
          <p className="ph__nt">New consultation booked</p>
          <p className="ph__nb">Chris M. · Fri, Jan 15 at 10:00 AM</p>
        </div>
      </div>
    </div>
  );
}

const SCREENS = [
  { t: "their phone", h: "your page", b: "they tap the ad and land on your booking page, on your own web address.", art: <BookingPage /> },
  { t: "their phone", h: "emma calls", b: "if they leave their number, she calls within about a minute and books it with them.", art: <EmmaCall /> },
  { t: "their phone", h: "it’s booked", b: "a confirmation, then reminders, so more people show up.", art: <Booked /> },
  { t: "your phone", h: "you know right away", b: "every new booking, and who’s coming in today each morning.", art: <Ping /> },
];

export function PhoneStory() {
  return (
    <ol className="ph">
      {SCREENS.map((s, i) => (
        <li key={s.h} data-reveal style={{ "--i": i } as React.CSSProperties}>
          <div className="ph__screen">{s.art}</div>
          <p className="ph__t">{s.t}</p>
          <h3>{s.h}</h3>
          <p>{s.b}</p>
        </li>
      ))}
    </ol>
  );
}
