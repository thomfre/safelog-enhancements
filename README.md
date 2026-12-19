# safelog-enhancements

My personal Tampermonkey script to make Safelog behave a bit more like I want it to.

## Flights from Hours (0.8, 0.10, 0.11, 0.12, 0.13)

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
