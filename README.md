# safelog-enhancements

My personal Tampermonkey script to make Safelog behave a bit more like I want it to.

## Flights from Hours (0.8, 0.10, 0.11, 0.12, 0.13, 0.14)

Hours (hours.limanovember.aero, «Log the day») opens New flight, `https://www.safelogweb.com/logbook/SingleFlight.aspx#hours=<payload>`, where the payload is
the flight as JSON (version 1), UTF-8 and base64url without padding. The script takes it out of the address at once
(the part after `#` is never sent to SafeLog's server), keeps it in the tab's `sessionStorage`, goes to «New flight»
and fills in what the payload holds: the date, the aircraft, the student and the front passenger, the airports and the
via, the takeoff and landing times, the total, the takeoffs and landings, PIC, instructor and night time, the flags
(training, gift card, right seat, no rental fee), the flight data from the track (distance, max and average altitude
and ground speed) and the instruction fields (certificate, course, lesson, school, amount earned).

People, airports and aircraft are SafeLog's own ids, so they are picked among SafeLog's quick buttons by name, ICAO code
and registration; what is not found there is listed in a small panel for picking by hand, together with the links for
the Links field and the METARs for Weather Conditions when they could not be filled in. Since 0.10 the links, the
METARs and the squawks are filled in too: the links (Links, SafeLog's «Instrument Approaches») and the METARs (Weather
Conditions) through SafeLog's own free text control (`InputControls.ETCTEXT.setText`), never over a text already
there; the squawks in Squawks, «4114, 7000». Nothing is saved: check the form and press Save. The flight is forgotten when the form is saved, when
«Done» is pressed in the panel, or after an hour. The payload's fields are described in Hours' `docs/tracks.md`.

Since 0.11 the approaches are filled in too, when the payload has `approaches` (`[{ airport, runway, goAround, count }]`,
from the flight's approaches in FlySto): «Approach details» gets one approach of the VFR type for each, with SafeLog's
own airport (picked by ICAO code among its quick buttons, as the departure and arrival are), the runway (SafeLog's own
runway where it knows the airport's runways, else as text) and Go Around, set the way SafeLog's own dialog sets them
(`Global_IAPs`, `putApproachesAsXml` and `ApproachesEdit_updateControlsOnFlightForm` in its `InputControls/IAP/IAP.js`),
which also sets the Non-Instrument count. Approach details already on the form (an airport, a runway, a note or a flag)
are left as they are.

Since 0.12 Comments, Route, Journal and Aircraft / System Problem are filled in too, when the payload has `comments`,
`route`, `journal` or `aircraftProblem` (typed in on Hours' draft, several lines each), through SafeLog's own free text
control as the links and the METARs are (type ids 1, 0, 3 and 7), never over a text already there; one that could not
be filled in is in the panel to copy.

Since 0.13 the panel lists the approaches put in Approach details, grouped as the logbook writes them («3 VFR 31
ENHD», «VFR 31 ENHD Go Around»), so they are seen before saving; an airport not among SafeLog's quick buttons is named
on its line («… (ENXX not found in SafeLog: no airport)»). When Approach details already had some and were left as they
are, the panel lists the approaches from Hours that were not put in, under its own caption.

Since 0.14 the times from the kneeboard's timers in Hours are filled in too, when the payload has `crossCountry`,
`instrumentActual` or `instrumentSim` (H:MM): Cross Country, Instrument Flying and Simulated instrument instruction.
SafeLog's ids for these three controls are not known, so the script never guesses one: it finds each control by its
visible label in the flight form («Cross Country»; «Instrument Flying», else «Instrument»; «Simulated instrument
instruction»), the whole label compared without regard to case (a trailing colon left out), and takes only a text box in
the same form row: the one the label is for, else the only one in SafeLog's field box around the label, else the only one
in its table row, else the only one in the cell right after the label's. When that does not lead to exactly one text
box, nothing is typed anywhere and the panel says «Fill in by hand: Cross country 1:10» under «Not filled in».

## Milestones to Hours (0.15)

Hours keeps the milestones now (round 268: its Milestones page, `https://hours.limanovember.aero/milestones`). On
SafeLog's milestones page the script takes the JSON SafeLog's own page fetches for its list and its timeline and shows a
small panel, «Milestones to Hours», with:

- **Send to Hours**: opens Hours' Milestones page with the milestones in the address's fragment,
  `#safelog=<payload>`, the payload being JSON, UTF-8 and base64url without padding (as Hours hands SafeLog a flight in
  `#hours=`, the other way round). The fragment never reaches a server; Hours takes it out of the address at once, shows
  what will change (new, changed, the same, in Hours but not in this import) and saves only on «Import». About 85
  milestones make some 15 000 characters; an address over 150 000 is not opened (use Copy for Hours).
- **Copy for Hours**: the same text to the clipboard, for «Paste from SafeLog» on Hours' Milestones page.

The payload (version 1) is `{ v: 1, from: 'safelog', total, complete, milestones: [{ id, agency, type, description,
date, dateFrom, expires, dashboard, unless }] }`: SafeLog's id, the agency, the type by its display name, the
description, the day it was got (`date`; `dateFrom` `date` when it is SafeLog's associated date, `flight` when it is the
associated flight's date), the expiry, and SafeLog's «include in the dashboard» and «unless not expiring for» code. Never
the logos, the HTML or anything else of SafeLog's answer. SafeLog's list holds one page (30); its timeline holds all of
them («<type> - <description>», split on the type's display name from SafeLog's own list of types, since a description
can hold « - » itself), so the timeline gives every milestone and the list the fields only it has, by id, for the pages of
the list that were seen (paging through SafeLog's list adds them). `complete` is true when the milestones are as many as
SafeLog's `totalResults`; only then does Hours mark one it has that SafeLog no longer has (it never deletes it). The code
that reduces SafeLog's JSON (`reduceSafelogMilestones` and the lines around it) is the same as Hours'
`lib/milestones.js` between its two «shared with the Safelog script» lines: keep them the same.

To see the page's answers, the script runs from `document-start` since 0.15.0 and watches the page's own requests
(`XMLHttpRequest` and `fetch`), only reading the answers from SafeLog's own site; everything else waits for the page
(`DOMContentLoaded`) as it did when the script ran at `document-idle`. When no answer was seen, the addresses the page
read whose names speak of milestones are read once more, on SafeLog's own site with the page's own session, and when
that finds nothing either the panel asks to change a filter on the page so SafeLog reads them again. The script sends
nothing anywhere else.

## The medical to Hours (0.16)

Hours keeps the medical now too (round 269: under **Medical** on its Certificates page,
`https://hours.limanovember.aero/certificates`, beside the licences; the year wheel, Today and the currency chip read its
days from there). On SafeLog's Medical tab the script takes the JSON SafeLog's own page fetches for it (the answer that
says `existsAnyMedical` and lists the medicals; watched the same way as the milestones', and read once more when it was
not seen, from the addresses the page read whose names speak of the medical) and shows a small panel, «Medical to
Hours», above the milestones' when both are there, with:

- **Send to Hours**: opens Hours' Certificates page with the medical in the address's fragment, `#safelog=<payload>`
  (JSON, UTF-8, base64url without padding, as the milestones). Hours takes it out of the address at once, shows what
  will change (new, changed, the same, in Hours but not in this import) and saves only on «Import».
- **Copy for Hours**: the same text to the clipboard, for «Paste from SafeLog» under Medical on Certificates.

The payload (version 1) is `{ v: 1, from: 'safelog', kind: 'medical', total, complete, medicals: [{ id, agency, type,
received, examined, expires, classes: [{ symbol, caption, expires }] }] }`: SafeLog's id, the agency («EASA»), the type
(«Class II»), the day it was received, the day of the examination, the expiry (SafeLog's, the latest of its classes')
and each class it covers with its own day (SafeLog's `expirations`: a Class 2 medical with LAPL privileges has two).
**Never SafeLog's `dateOfBirth`, its `summaryHtml`, the logos, the scans or anything else**: the reduction drops them
before anything leaves the page, and the script keeps only the reduced medicals while the page is open. Only SafeLog's
list is read (its timeline is one span over all of them). `complete` is true when the medicals are as many as SafeLog's
`totalResults`; only then does Hours mark one it has that SafeLog no longer has (it never deletes it). The code that
reduces SafeLog's JSON (`reduceSafelogMedicals` and the lines around it) is the same as Hours' `lib/medicals.js` between
its two «shared with the Safelog script (medical)» lines, and uses `safelogDay`, `safelogText` and
`encodeMilestonePayload` from the milestones' shared part: keep them the same. Since 0.16.0 the milestones' reading
leaves the Medical tab's answer alone (it has a timeline and a list too).

## TMS and Hours (`tms-and-hours.userscript.js`, a script of its own)

For NLF's TMS (`https://tms.nlf.no`, and its development server `https://tmsdev.nlf.no`). Install it from
[the file itself](https://raw.githubusercontent.com/thomfre/safelog-enhancements/main/tms-and-hours.userscript.js). It goes both ways:

- **From the kneeboard to TMS.** Hours («Mark … in TMS», on Log the day and in the debrief) opens a lesson with the exercises ticked on the kneeboard in the address, after `#hours=`:
  `{ v: 1, enrolment, lessons: [{ id, day, done: ['12.1', 'Utkikk'] }] }`, base64url. A small panel lists them, each with the lowest grade TMS asks for on that exercise (`min_grade`) chosen beforehand, to be changed or left out. Nothing is sent before «Set … in TMS», and an exercise
  that has a grade is never changed: the lesson is read once more right before. Each grade is sent as TMS' own page does it (`POST /api/v1/enrolment/<n>/data`, one `setExerciseGrade` at a time); it stops at the first that fails, and what it says afterwards is what TMS then has.
- **What is left, to Hours.** «Send what is left to Hours» opens `https://hours.limanovember.aero/students/from-tms#<list>`: `{ v: 1, site, enrolment, lessons: [{ id, done, left, day }], untouched }`, where `left` is the numbers of the exercises TMS does not have as passed (never those without a
  number, the optional ones or those brought along from another lesson). Hours shows it, and saves only when asked to. **No grade, no comment, no name and nothing else about the student** is in it, and Hours refuses a list that has more in it.

The part of an address after `#` never reaches a server, and the script takes it out at once. What Hours handed over is kept in the tab's `sessionStorage` for an hour, in case TMS asks for a login; of TMS' answers nothing is kept. The shapes are Hours' `lib/tmsHand.js` and `lib/tmsLeft.js`: change
them together. Tried by Hours' node test `r352-tms-script`, against a made-up TMS.

Checking a change: `node --check safelog-enhancements.userscript.js`, Prettier with Hours' settings, and Hours' node
tests of the script (`r261t-safelog`, `r268m-milestones`, `r269m-medical`).
