# safelog-enhancements

My personal Tampermonkey script to make Safelog behave a bit more like I want it to.

## Flights from Hours (0.8)

Hours (hours.limanovember.aero, «Log the day») opens New flight, `https://www.safelogweb.com/logbook/SingleFlight.aspx#hours=<payload>`, where the payload is
the flight as JSON (version 1), UTF-8 and base64url without padding. The script takes it out of the address at once
(the part after `#` is never sent to SafeLog's server), keeps it in the tab's `sessionStorage`, goes to «New flight»
and fills in what the payload holds: the date, the aircraft, the student and the front passenger, the airports and the
via, the takeoff and landing times, the total, the takeoffs and landings, PIC, instructor and night time, the flags
(training, gift card, right seat, no rental fee), the flight data from the track (distance, max and average altitude
and ground speed) and the instruction fields (certificate, course, lesson, school, amount earned).

People, airports and aircraft are SafeLog's own ids, so they are picked among SafeLog's quick buttons by name, ICAO code
and registration; what is not found there is listed in a small panel for picking by hand, together with the links for
the Links field and (0.9) the METARs for Weather Conditions, each with a button to copy them (both are SafeLog's free
text, which its own script draws, so they are pasted by hand). Nothing is saved: check the form and press Save. The flight is forgotten when the form is saved, when
«Done» is pressed in the panel, or after an hour. The payload's fields are described in Hours' `docs/tracks.md`.
