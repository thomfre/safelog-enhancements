// ==UserScript==
// @name         LimaNovember.Aero - Safelog Enhancements
// @namespace    https://limanovember.aero/
// @version      0.14.0
// @description  Make Safelog work like I want to, and fill in flights from Hours
// @icon         https://limanovember.aero/images/icon.png
// @author       thomfre
// @match        https://www.safelogweb.com/*
// @grant        GM_getResourceText
// @grant        unsafeWindow
// @downloadURL  https://raw.githubusercontent.com/thomfre/safelog-enhancements/main/safelog-enhancements.userscript.js
// @updateURL    https://raw.githubusercontent.com/thomfre/safelog-enhancements/main/safelog-enhancements.userscript.meta.js
// ==/UserScript==

const ID_PREFIX = 'ctl00_ctl00_contentHolder_pageBody_';
const FORM_TABLE_ID = `${ID_PREFIX}formLayoutTable`;

// Custom text fields (FAATEX___X) where suggestions and quick buttons are just noise.
// G (Logbook in use) is left alone on purpose. K, L and M (Student Lesson, Operating School,
// Student Course) are new in Safelog - add them here if you want them quiet as well.
const quietTextFields = ['A', 'B', 'C', 'D', 'E', 'F', 'H', 'I', 'J'];

// Time-of-day fields that should default to LOCAL on new flights
const setLocal = [`${ID_PREFIX}DEPARTURETIME_lstAMPM`, `${ID_PREFIX}ARRIVALTIME_lstAMPM`];

// The "Instrument Approaches" free text type (ETCTEXT type id 8) is used for links
const ETCTEXT_ORIGINAL_LABEL = 'Instrument Approaches';
const ETCTEXT_NEW_LABEL = 'Links';

// SafeLog's other free texts filled in from Hours (0.12): the payload's key, SafeLog's type id and its label
const NOTE_TEXTS = [
    { key: 'comments', typeId: 1, label: 'Comments' },
    { key: 'route', typeId: 0, label: 'Route' },
    { key: 'journal', typeId: 3, label: 'Journal' },
    { key: 'aircraftProblem', typeId: 7, label: 'Aircraft / System Problem' }
];

// The times from the kneeboard's timers in Hours (0.14): the payload's key, the name in the panel, and the labels of
// SafeLog's control, most exact first. SafeLog's ids for these controls are not known here, so each is found by its
// visible label in the flight form (inputByLabel), never by a guessed id; when it is not found the panel says to fill it
// in by hand, with the time.
const LABELLED_TIMES = [
    { key: 'crossCountry', name: 'Cross country', labels: ['Cross Country'] },
    { key: 'instrumentActual', name: 'Instrument flying', labels: ['Instrument Flying', 'Instrument'] },
    { key: 'instrumentSim', name: 'Simulated instrument instruction', labels: ['Simulated instrument instruction'] }
];

const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

const addStyle = (css) => {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
};

const quietenTextFields = () => {
    const css = [];

    quietTextFields.forEach((letter) => {
        const containerId = `${ID_PREFIX}FAATEX___${letter}`;

        // Recent-value buttons + the new suggestion dropdown (rendered by STEXT.js)
        css.push(`#${containerId}_cacheButtonsContainer`);
        css.push(`#${containerId} ul.dropdown-list`);

        const input = document.getElementById(`${containerId}_txtValue`);
        if (input) {
            input.onfocus = null;
            input.setAttribute('autocomplete', 'off');
        }

        // Keep the suggestion list empty as well as hidden, so that Enter/arrow keys
        // can't pick a suggestion that isn't visible
        const dropdown = document.querySelector(`#${containerId} ul.dropdown-list`);
        if (dropdown) {
            const empty = () => {
                if (dropdown.firstChild) {
                    dropdown.replaceChildren();
                }
            };
            empty();
            new MutationObserver(empty).observe(dropdown, { childList: true });
        }
    });

    addStyle(`${css.join(',\n')} { display: none !important; }`);
};

// Renames "Instrument Approaches" to "Links" inside the free text (ETCTEXT) control.
// The control is rendered client side, so we watch it and relabel whatever shows up.
const relabelEtcText = () => {
    const container = document.getElementById(`${ID_PREFIX}ETCTEXT`);
    if (!container) {
        return;
    }

    const skipTags = ['TEXTAREA', 'SCRIPT', 'STYLE'];
    const labelAttributes = ['placeholder', 'title', 'aria-label', 'value'];

    const relabelTextNode = (node) => {
        // The hidden textarea holds the JSON that is posted back - never touch that
        if (node.parentElement && skipTags.includes(node.parentElement.tagName)) return;

        if (node.nodeValue && node.nodeValue.includes(ETCTEXT_ORIGINAL_LABEL)) {
            node.nodeValue = node.nodeValue.replaceAll(ETCTEXT_ORIGINAL_LABEL, ETCTEXT_NEW_LABEL);
        }
    };

    const relabelElement = (el) => {
        if (skipTags.includes(el.tagName)) return;

        labelAttributes.forEach((attr) => {
            if (attr === 'value' && !['BUTTON', 'INPUT'].includes(el.tagName)) return;
            if (attr === 'value' && el.tagName === 'INPUT' && !['button', 'submit'].includes(el.type)) return;

            const value = el.getAttribute(attr);
            if (value && value.includes(ETCTEXT_ORIGINAL_LABEL)) {
                el.setAttribute(attr, value.replaceAll(ETCTEXT_ORIGINAL_LABEL, ETCTEXT_NEW_LABEL));
            }
        });
    };

    const relabel = (root) => {
        if (root.nodeType === Node.TEXT_NODE) {
            relabelTextNode(root);
            return;
        }
        if (root.nodeType !== Node.ELEMENT_NODE) return;

        relabelElement(root);
        root.querySelectorAll('*').forEach(relabelElement);

        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            relabelTextNode(walker.currentNode);
        }
    };

    relabel(container);

    new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
            if (mutation.type === 'characterData') {
                relabelTextNode(mutation.target);
            } else if (mutation.type === 'attributes') {
                relabelElement(mutation.target);
            } else {
                mutation.addedNodes.forEach(relabel);
            }
        });
    }).observe(container, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: labelAttributes
    });
};

const isNewFlight = () => {
    if (document.URL.includes('logxid')) return false;

    // The page header says "New Flight" (SINGLEFLIGHTNEW icon) when adding a flight
    const icon = document.querySelector('img.pageHeaderCaptionIcon');
    return !icon || (icon.getAttribute('src') || '').includes('SINGLEFLIGHTNEW');
};

const setNewFlightDefaults = () => {
    setLocal.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;

        if (el.value !== 'LOCAL') {
            el.value = 'LOCAL';
            if (typeof pageWindow.InputControl_TIMEOFDAY_timeOfDayChanged === 'function') {
                pageWindow.InputControl_TIMEOFDAY_timeOfDayChanged(id);
            }
        }
    });

    const logbookInUse = document.getElementById(`${ID_PREFIX}FAATEX___G_txtValue`);
    if (logbookInUse && !logbookInUse.value) {
        logbookInUse.value = 'PPL';
    }

    const holdersOperatingCapacity = document.getElementById(`${ID_PREFIX}HOLDERSOPERATINGCAPACITY_lstValue`);
    if (holdersOperatingCapacity) {
        holdersOperatingCapacity.value = '16'; // 16 = INST
    }
};

// ---------------------------------------------------------------------------------------------------------------------
// A flight from Hours (hours.limanovember.aero, «Log the day»). Hours opens New flight with #hours=<payload> at the end,
// where the payload is the flight as JSON (version 1), UTF-8 and base64url. The part after # never leaves the browser.
// The flight is kept in this tab's sessionStorage until it is saved, «Done» is pressed or it is an hour old, so it
// survives SafeLog's own page reloads (choosing an aircraft posts the page back). Only what the payload holds is filled
// in; people, airports and aircraft are picked among SafeLog's own quick buttons, and what is not found there is listed
// for picking by hand. Nothing is saved: Save stays yours.
// ---------------------------------------------------------------------------------------------------------------------

const HOURS_STORAGE_KEY = 'safelogEnhancements.hoursFlight';
const HOURS_MAX_AGE_MS = 60 * 60 * 1000;
// How many times the same flight may be filled in, counting the reloads SafeLog makes on its own
const HOURS_MAX_FILLS = 4;

const decodeHoursPayload = (text) => {
    try {
        const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        const flight = JSON.parse(new TextDecoder().decode(bytes));
        if (!flight || flight.v !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(flight.date || '')) {
            console.warn('Safelog Enhancements: the flight from Hours is not a version 1 flight');
            return null;
        }
        return flight;
    } catch (error) {
        console.warn('Safelog Enhancements: could not read the flight from Hours', error);
        return null;
    }
};

const readStoredFlight = () => {
    try {
        const stored = JSON.parse(sessionStorage.getItem(HOURS_STORAGE_KEY) || 'null');
        if (!stored || !stored.flight) return null;
        if (Date.now() - stored.received > HOURS_MAX_AGE_MS) {
            sessionStorage.removeItem(HOURS_STORAGE_KEY);
            return null;
        }
        return stored;
    } catch {
        return null;
    }
};

const storeFlight = (stored) => {
    try {
        sessionStorage.setItem(HOURS_STORAGE_KEY, JSON.stringify(stored));
    } catch {
        // Private mode or storage full: the flight is filled in once, without surviving a reload
    }
};

const forgetFlight = () => {
    try {
        sessionStorage.removeItem(HOURS_STORAGE_KEY);
    } catch {
        // Nothing to forget
    }
};

// Takes the flight out of the address (so a reload or a bookmark does not bring it back) and keeps it for this tab
const takeFlightFromAddress = () => {
    const match = window.location.hash.match(/[#&]hours=([A-Za-z0-9_-]+)/);
    if (!match) return;

    history.replaceState(null, '', window.location.pathname + window.location.search);

    const flight = decodeHoursPayload(match[1]);
    if (flight) {
        storeFlight({ flight, received: Date.now(), fills: 0 });
    }
};

const normalised = (text) =>
    String(text || '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

const registrationKey = (text) =>
    String(text || '')
        .replace(/[^A-Za-z0-9]/g, '')
        .toUpperCase();

const field = (name, part) => document.getElementById(`${ID_PREFIX}${name}${part ? `_${part}` : ''}`);

const inputControls = () => pageWindow.InputControls || {};

// Calls InputControls.<type>.<method>(…) as SafeLog's own buttons do; false when the page has no such method
const callControl = (type, method, ...args) => {
    const control = inputControls()[type];
    if (!control || typeof control[method] !== 'function') return false;
    control[method](...args);
    return true;
};

const fireChange = (element) => element.dispatchEvent(new Event('change', { bubbles: true }));

const isShown = (element) => !!element && getComputedStyle(element).display !== 'none' && element.offsetParent !== null;

// The value a quick button gives, found by the button's text, among SafeLog's buttons calling the given setters.
// People and airports are SafeLog's own ids, so a name or an ICAO code can only be matched where SafeLog shows it.
const quickButtonValue = (setters, text) => {
    const wanted = normalised(text);
    const buttons = Array.from(document.querySelectorAll('a.cacheButtonsButton[data-button-value]'));
    const found = buttons.find((button) => {
        const onclick = button.getAttribute('onclick') || '';
        return setters.some((setter) => onclick.includes(setter)) && normalised(button.textContent) === wanted;
    });
    return found ? found.getAttribute('data-button-value') : null;
};

// The aircraft SafeLog lists for quick picking (the JSON on the registration control), searched for the registration
const aircraftIdOf = (registration) => {
    const container = field('ACREG', 'cacheButtonsContainer');
    const wanted = registrationKey(registration);
    if (!container || !wanted) return null;

    let configuration;
    try {
        configuration = JSON.parse(container.getAttribute('data-recently-used-block-configuration') || 'null');
    } catch {
        return null;
    }

    const seen = new Set();
    const search = (value) => {
        if (!value || typeof value !== 'object' || seen.has(value)) return null;
        seen.add(value);
        if (value.aircraftid && registrationKey(value.registration) === wanted) return String(value.aircraftid);
        for (const child of Object.values(value)) {
            const id = search(child);
            if (id) return id;
        }
        return null;
    };
    return search(configuration);
};

// A control's label as shown, compared whole and case-insensitively: the spaces made one, a trailing colon or asterisk
// left out («Cross Country:» is «cross country»)
const labelText = (element) => normalised(element.textContent).replace(/[\s:*]+$/, '');

// The inputs a time can be typed in: not hidden, not a checkbox, a radio or a button
const isTextInput = (input) =>
    !['hidden', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file'].includes(String(input.getAttribute('type') || 'text').toLowerCase());

// The one text input of a part of the form, or null when there is none or more than one (SafeLog's own text boxes end
// in _txtValue: when there are several inputs, only those count)
const onlyInput = (root) => {
    if (!root) return null;
    const inputs = Array.from(root.querySelectorAll('input')).filter(isTextInput);
    const own = inputs.filter((input) => /_txtValue$/.test(input.id || ''));
    const list = own.length > 0 ? own : inputs;
    return list.length === 1 ? list[0] : null;
};

// The input a label belongs to, only in its own form row: the input the label is for; else the one input of SafeLog's
// field box around it (div[FieldName], as its own scripts find the controls); else the one input of its table row; else,
// in a row of several fields, the one input of the cell right after the label's. null when that is not one input.
const inputForLabel = (label) => {
    const form = document.getElementById(FORM_TABLE_ID);
    const inForm = (input) => (input && form && form.contains(input) && isTextInput(input) ? input : null);
    const forId = label.tagName === 'LABEL' ? label.getAttribute('for') : null;
    if (forId) return inForm(document.getElementById(forId));
    const box = label.closest('[FieldName]');
    const inBox = inForm(onlyInput(box));
    if (inBox) return inBox;
    const row = label.closest('tr');
    if (!row) return null;
    const inRow = inForm(onlyInput(row));
    if (inRow) return inRow;
    const cell = label.closest('td, th');
    return cell && row.contains(cell) ? inForm(onlyInput(cell.nextElementSibling)) : null;
};

// The input of the control whose visible label is one of these (whole, case-insensitive), tried in order; only when the
// label leads to exactly one input in the flight form, never a guess
const inputByLabel = (labels) => {
    const form = document.getElementById(FORM_TABLE_ID);
    if (!form) return null;
    const elements = Array.from(form.querySelectorAll('label, span, td, th, div, a'));
    for (const wanted of labels.map(normalised)) {
        const found = new Set();
        elements.forEach((element) => {
            if (labelText(element) !== wanted) return;
            const input = inputForLabel(element);
            if (input) found.add(input);
        });
        if (found.size === 1) return Array.from(found)[0];
        if (found.size > 1) return null;
    }
    return null;
};

const makeFiller = () => {
    const filled = [];
    const missing = [];

    const valueOf = (name) => {
        const input = field(name, 'txtValue');
        return input ? input.value : null;
    };

    const text = (name, label, value) => {
        if (value === undefined || value === null || value === '') return;
        const input = field(name, 'txtValue');
        if (!input) {
            missing.push(`${label}: no such field`);
            return;
        }
        if (input.value === String(value)) {
            filled.push(label);
            return;
        }
        if (!callControl('STEXT', 'setValue', `${ID_PREFIX}${name}`, String(value))) {
            input.value = String(value);
            fireChange(input);
        }
        filled.push(label);
    };

    // Fields that keep their value in the text box itself (numbers, money and durations) and react to its change
    const typed = (name, label, value, type) => {
        if (value === undefined || value === null || value === '') return;
        const input = field(name, 'txtValue');
        if (!input) {
            missing.push(`${label}: no such field`);
            return;
        }
        if (input.value !== String(value)) {
            if (!(type && callControl(type, 'setValue', `${ID_PREFIX}${name}`, String(value)))) {
                input.value = String(value);
                fireChange(input);
            }
        }
        filled.push(label);
    };

    const bool = (name, label, value) => {
        if (typeof value !== 'boolean') return;
        const checkbox = field(name, 'chkValue');
        if (!checkbox) {
            missing.push(`${label}: no such field`);
            return;
        }
        if (checkbox.checked !== value) {
            checkbox.click();
            if (checkbox.checked !== value) {
                checkbox.checked = value;
                fireChange(checkbox);
            }
        }
        filled.push(label);
    };

    const time = (name, label, value) => {
        const match = /^(\d{1,2}):(\d{2})$/.exec(value || '');
        if (!match) return;
        const hours = match[1].padStart(2, '0');
        const minutes = match[2];

        const hourList = field(name, 'lstHH');
        const minuteList = field(name, 'lstMM');
        const textBox = field(name, 'txtHHMM');
        const listsHave = (list, wanted) => !!list && Array.from(list.options).some((option) => option.value === wanted);

        if (isShown(textBox) || !listsHave(hourList, hours) || !listsHave(minuteList, minutes)) {
            if (!textBox) {
                missing.push(`${label}: no such field`);
                return;
            }
            textBox.value = `${hours}:${minutes}`;
            fireChange(textBox);
        } else {
            hourList.value = hours;
            minuteList.value = minutes;
            fireChange(hourList);
            fireChange(minuteList);
        }
        filled.push(label);
    };

    const person = (name, label, value) => {
        if (!value) return;
        const id = quickButtonValue(['InputControls.PERSON.setValue'], value);
        if (!id) {
            missing.push(`${label}: ${value} (not among SafeLog's quick buttons, pick by hand)`);
            return;
        }
        if (valueOf(name) !== id) callControl('PERSON', 'setValue', `${ID_PREFIX}${name}`, id);
        filled.push(label);
    };

    const airportId = (icao) => quickButtonValue(['InputControls.AIRPORT.setValue', 'InputControls.ROUTEVIA.addValue'], icao);

    const airport = (name, label, value) => {
        if (!value) return;
        const id = airportId(value);
        if (!id) {
            missing.push(`${label}: ${value} (not among SafeLog's quick buttons, pick by hand)`);
            return;
        }
        if (valueOf(name) !== id) callControl('AIRPORT', 'setValue', `${ID_PREFIX}${name}`, id);
        filled.push(label);
    };

    const via = (list) => {
        if (!Array.isArray(list) || list.length === 0) return;
        // Only added on an empty Via, so a reload does not add the same airports twice
        const already = valueOf('ROUTEVIA');
        list.forEach((icao) => {
            const id = airportId(icao);
            if (!id) {
                missing.push(`Via: ${icao} (not among SafeLog's quick buttons, pick by hand)`);
                return;
            }
            if (!already) callControl('ROUTEVIA', 'addValue', `${ID_PREFIX}ROUTEVIA`, id);
        });
        filled.push('Via');
    };

    // A time found by its label (0.14: the kneeboard's timers); a control not found is left to be filled in by hand,
    // and the panel says so with the time
    const labelledTime = (name, labels, value) => {
        if (!/^\d{1,3}:\d{2}$/.test(String(value || ''))) return false;
        const input = inputByLabel(labels);
        if (!input) {
            missing.push(`Fill in by hand: ${name} ${value}`);
            return false;
        }
        const own = new RegExp(`^${ID_PREFIX}(.+)_txtValue$`).exec(input.id || '');
        if (own) {
            typed(own[1], name, value);
            return true;
        }
        if (input.value !== String(value)) {
            input.value = String(value);
            fireChange(input);
        }
        filled.push(name);
        return true;
    };

    const capacity = (value) => {
        if (!value) return;
        const list = field('HOLDERSOPERATINGCAPACITY', 'lstValue');
        const option = list && Array.from(list.options).find((o) => normalised(o.textContent) === normalised(value));
        if (!option) {
            missing.push(`Holder's operating capacity: ${value} (not in the list)`);
            return;
        }
        if (list.value !== option.value && !callControl('FIELDOPTIONSFIELD', 'setValue', `${ID_PREFIX}HOLDERSOPERATINGCAPACITY`, option.value)) {
            list.value = option.value;
            fireChange(list);
        }
        filled.push("Holder's operating capacity");
    };

    // SafeLog's free texts (ETCTEXT: Comments, Weather Conditions, Links …) through its own InputControls.ETCTEXT.setText,
    // which keeps the JSON that is posted and shows the text's row; a text already there and different is left alone.
    // true when it was filled
    const freeText = (typeId, label, value) => {
        const wanted = typeof value === 'string' ? value.trim() : '';
        if (!wanted) return false;
        const container = field('ETCTEXT');
        const control = inputControls().ETCTEXT;
        if (!container || !control || typeof control.getList !== 'function' || typeof control.setText !== 'function') {
            missing.push(`${label}: SafeLog's free text was not found, copy it from below`);
            return false;
        }
        const item = (control.getList(container) || []).find((x) => x.typeId === typeId);
        if (!item) {
            missing.push(`${label}: no such free text in SafeLog, copy it from below`);
            return false;
        }
        const now = (item.text || '').trim();
        if (now && now !== wanted) {
            missing.push(`${label}: SafeLog has another text there, left as it is (copy it from below)`);
            return false;
        }
        if (now !== wanted) {
            control.setText(container, typeId, wanted);
            try {
                if (typeof control.updateAvailableWidth === 'function') control.updateAvailableWidth(container);
            } catch {
                // Only the textarea's size
            }
        }
        filled.push(label);
        return true;
    };

    // The approaches (0.11): Approach details filled in as SafeLog's own dialog fills them (assets/safelog/InputControls/
    // IAP/IAP.js): one approach of the VFR type for each, with its airport, its runway and Go Around, put in Global_IAPs,
    // then putApproachesAsXml (the hidden field that is saved) and ApproachesEdit_updateControlsOnFlightForm (which also
    // sets the Non-Instrument count). list: [{ airport (ICAO), runway, goAround, count }]. Approach details already there
    // (an airport, a runway, a note or a flag on any of them) are left as they are, so a reload or your own work is kept.
    // 0.13: what was filled in is kept in approachLines for the panel, grouped as the logbook writes them («3 VFR 31
    // ENHD», «VFR 31 ENHD Go Around»), an airport not found named on its line; approachesKept is true when the details
    // already there were left, and approachLines are then the approaches from Hours that were not put in.
    const approachLines = [];
    let approachesKept = false;
    // One line as the logbook writes it: the count when more than one, the type, the runway, the airport, Go Around
    const approachLine = (count, type, runway, airport, goAround) =>
        [count > 1 ? String(count) : '', type, runway, airport, goAround ? 'Go Around' : ''].filter(Boolean).join(' ');
    const approaches = async (list) => {
        if (!Array.isArray(list) || list.length === 0) return false;
        const page = pageWindow;
        const needed = ['IAP', 'putApproachesAsXml', 'ApproachesEdit_updateControlsOnFlightForm'];
        if (needed.some((name) => typeof page[name] !== 'function')) {
            missing.push("Approaches: SafeLog's approach details were not found, fill them in by hand");
            return false;
        }
        const current = Array.isArray(page.Global_IAPs) ? Array.from(page.Global_IAPs) : [];
        if (typeof page.ApproachesEdit_hasDetails === 'function' && current.some((iap) => page.ApproachesEdit_hasDetails(iap))) {
            filled.push('Approaches (details already there, left as they are)');
            approachesKept = true;
            list.forEach((a) => {
                if (!a) return;
                const count = Math.max(1, Math.min(99, Number.parseInt(a.count, 10) || 1));
                const airport = String(a.airport || '').trim();
                approachLines.push(approachLine(count, 'VFR', String(a.runway || '').trim(), airport.toUpperCase(), !!a.goAround));
            });
            return true;
        }
        const types = Array.isArray(page.Global_IAPTypes) ? Array.from(page.Global_IAPTypes) : [];
        const visual = Number(page.Global_DefaultVisualIAPTypeId) || Number(types.find((t) => t && t.iaptype === 'VFR')?.iaptypeid) || 0;
        if (!visual) {
            missing.push('Approaches: SafeLog has no VFR approach type, fill them in by hand');
            return false;
        }
        const made = [];
        const notFound = new Set();
        // The type's name as SafeLog has it, for the panel's lines
        const typeName = String(types.find((t) => t && Number(t.iaptypeid) === visual)?.iaptype || '').trim() || 'VFR';
        list.forEach((a) => {
            const count = Math.max(1, Math.min(99, Number.parseInt(a && a.count, 10) || 1));
            const airportid = a && a.airport ? Number(airportId(a.airport)) || 0 : 0;
            if (a && a.airport && !airportid) notFound.add(a.airport);
            const runway = a && a.runway ? String(a.runway).trim().substring(0, 25) : '';
            const before = made.length;
            for (let i = 0; i < count && made.length < 99; i++) {
                const iap = new page.IAP(visual);
                iap.airportid = airportid;
                iap.isgoaround = !!(a && a.goAround);
                made.push({ iap, runway });
            }
            if (made.length > before) {
                const airport = a && a.airport ? String(a.airport).trim().toUpperCase() : '';
                const line = approachLine(made.length - before, typeName, runway, airport, !!(a && a.goAround));
                approachLines.push(airport && !airportid ? `${line} (${airport} not found in SafeLog: no airport)` : line);
            }
        });
        notFound.forEach((icao) =>
            missing.push(`Approaches: ${icao} is not among SafeLog's quick buttons, so its approaches have no airport (pick it in Approach details)`)
        );
        // SafeLog's airports with their runways, so the runway is SafeLog's own (its id) where it knows it
        if (typeof page.ApproachesEdit_loadAirports === 'function') {
            try {
                await page.ApproachesEdit_loadAirports(made.map((m) => m.iap));
            } catch {
                // The runway is then kept as text
            }
        }
        made.forEach(({ iap, runway }) => {
            if (!runway) return;
            if (typeof page.ApproachesEdit_setRunwayText === 'function') page.ApproachesEdit_setRunwayText(iap, runway);
            else iap.rwyi = runway;
        });
        // The list made in the page's own world, as SafeLog's functions expect it
        const iaps = page.JSON.parse('[]');
        made.forEach(({ iap }) => iaps.push(iap));
        page.Global_IAPs = iaps;
        page.putApproachesAsXml();
        page.ApproachesEdit_updateControlsOnFlightForm();
        filled.push(`Approaches (${made.length})`);
        return true;
    };

    return {
        filled,
        missing,
        valueOf,
        text,
        typed,
        bool,
        time,
        person,
        airport,
        via,
        capacity,
        labelledTime,
        freeText,
        approaches,
        approachLines,
        get approachesKept() {
            return approachesKept;
        }
    };
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The kneeboard's timers (0.14): Cross Country, Instrument Flying and Simulated instrument instruction, each by its label
const fillLabelledTimes = (fill, flight) => LABELLED_TIMES.forEach(({ key, name, labels }) => fill.labelledTime(name, labels, flight[key]));

// freeTexts: the free texts filled in ({ links, weather }), so the panel only offers to copy those that were not;
// approaches (0.13): { lines, kept }, the approaches filled in (or, kept, those from Hours left out), shown before saving
const showHoursPanel = (flight, filled, missing, freeTexts = {}, approaches = { lines: [], kept: false }) => {
    document.getElementById('hours-flight-panel')?.remove();

    addStyle(`
        #hours-flight-panel { position: fixed; right: 16px; bottom: 16px; z-index: 100000; width: 360px; max-height: 60vh;
            overflow: auto; background: #fff; color: #222; border: 1px solid #bbb; border-radius: 8px; padding: 12px 14px;
            box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2); font: 13px/1.4 system-ui, sans-serif; }
        #hours-flight-panel h3 { margin: 0 0 6px; font-size: 14px; }
        #hours-flight-panel ul { margin: 4px 0 8px; padding-left: 18px; }
        #hours-flight-panel .hours-missing { color: #9a3b00; }
        #hours-flight-panel button { margin: 4px 6px 0 0; padding: 4px 10px; cursor: pointer; }
        #hours-flight-panel a { word-break: break-all; }
        #hours-flight-panel pre { margin: 4px 0 4px; padding: 6px 8px; background: #f4f4f4; border-radius: 4px;
            white-space: pre-wrap; word-break: break-word; font: 11px/1.35 ui-monospace, monospace; }
    `);

    const panel = document.createElement('div');
    panel.id = 'hours-flight-panel';

    const heading = document.createElement('h3');
    const route = [flight.from, ...(flight.via || []), flight.to].filter(Boolean).join(' – ');
    heading.textContent = `From Hours: ${[flight.date, flight.registration, route].filter(Boolean).join(', ')}`;
    panel.appendChild(heading);

    const list = (title, items, className) => {
        if (items.length === 0) return;
        const caption = document.createElement('div');
        caption.textContent = title;
        if (className) caption.className = className;
        panel.appendChild(caption);
        const ul = document.createElement('ul');
        items.forEach((item) => {
            const li = document.createElement('li');
            li.textContent = item;
            if (className) li.className = className;
            ul.appendChild(li);
        });
        panel.appendChild(ul);
    };

    list(`Filled in (${filled.length}), check before saving:`, [filled.join(', ')]);
    list('Not filled in:', missing, 'hours-missing');

    // 0.13: the approaches put in Approach details, as the logbook writes them, so they are seen before saving
    list(
        approaches.kept ? 'Approaches from Hours, not put in (Approach details already had some):' : 'Approaches in Approach details:',
        Array.isArray(approaches.lines) ? approaches.lines : []
    );

    // The links and the METARs go in SafeLog's free texts (0.10: filled in through its own control); to copy here only
    // when that did not work
    if (Array.isArray(flight.links) && flight.links.length > 0 && !freeTexts.links) {
        list('Links for the Links field:', flight.links);
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.textContent = 'Copy the links';
        copy.addEventListener('click', () => navigator.clipboard?.writeText(flight.links.join('\n')));
        panel.appendChild(copy);
    }

    if (typeof flight.weather === 'string' && flight.weather.trim() && !freeTexts.weather) {
        const caption = document.createElement('div');
        caption.textContent = 'METARs for Weather Conditions:';
        panel.appendChild(caption);
        const pre = document.createElement('pre');
        pre.textContent = flight.weather;
        panel.appendChild(pre);
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.textContent = 'Copy the METARs';
        copy.addEventListener('click', () => navigator.clipboard?.writeText(flight.weather));
        panel.appendChild(copy);
    }

    // 0.12: Comments, Route, Journal and Aircraft / System Problem, to copy here only when they could not be filled in
    NOTE_TEXTS.forEach(({ key, label }) => {
        const text = typeof flight[key] === 'string' ? flight[key].trim() : '';
        if (!text || freeTexts[key]) return;
        const caption = document.createElement('div');
        caption.textContent = `${label}:`;
        panel.appendChild(caption);
        const pre = document.createElement('pre');
        pre.textContent = text;
        panel.appendChild(pre);
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.textContent = `Copy ${label}`;
        copy.addEventListener('click', () => navigator.clipboard?.writeText(text));
        panel.appendChild(copy);
    });

    const done = document.createElement('button');
    done.type = 'button';
    done.textContent = 'Done';
    done.title = 'Forget the flight from Hours in this tab';
    done.addEventListener('click', () => {
        forgetFlight();
        panel.remove();
    });
    panel.appendChild(done);

    document.body.appendChild(panel);
};

const fillFromHours = async (stored) => {
    const flight = stored.flight;
    stored.fills = (stored.fills || 0) + 1;
    storeFlight(stored);

    // Saving ends it, so «On Save, start a new flight» gets an empty form
    field('cmdSave')?.addEventListener('click', forgetFlight);

    const fill = makeFiller();

    // The date first and then the aircraft, since choosing an aircraft may post the page back; after the reload the
    // flight is filled in again, and what already has its value is left alone
    if (flight.date && fill.valueOf('FLIGHTDATE') !== flight.date) {
        callControl('DATE', 'setValue', `${ID_PREFIX}FLIGHTDATE`, flight.date);
    }
    if (flight.date) fill.filled.push('Date');

    if (flight.registration) {
        const id = aircraftIdOf(flight.registration);
        if (!id) {
            fill.missing.push(`Registration: ${flight.registration} (not among SafeLog's aircraft, pick by hand)`);
        } else {
            if (fill.valueOf('ACREG') !== id) {
                callControl('ACREGISTRATION', 'setValue', `${ID_PREFIX}ACREG`, id);
                await wait(1500);
            }
            fill.filled.push('Registration');
        }
    }

    fill.capacity(flight.capacity);
    fill.person('FAACREW___N', 'Student', flight.student);
    fill.person('FAACREW___I', 'Passenger front', flight.passengerFront);

    fill.airport('DEPARTUREAIRPORT', 'Departure', flight.from);
    fill.via(flight.via);
    fill.airport('ARRIVALAIRPORT', 'Arrival', flight.to);
    await wait(200);

    fill.time('DEPARTURETIME', 'Departure time', flight.takeoff);
    fill.time('ARRIVALTIME', 'Arrival time', flight.landing);
    // SafeLog may work out the total from the times, so the total (block time) is set after them
    await wait(400);
    fill.typed('TOTALFLIGHTTIME', 'Total flight time', flight.total);

    fill.typed('DAYTAKEOFFS', 'Day T-O', flight.dayTakeoffs, 'POSINTEGER');
    fill.typed('DAYLANDINGS', 'Day Ldg', flight.dayLandings, 'POSINTEGER');
    fill.typed('NIGHTTAKEOFFS', 'Night T-O', flight.nightTakeoffs, 'POSINTEGER');
    fill.typed('NIGHTLANDINGS', 'Night Ldg', flight.nightLandings, 'POSINTEGER');
    fill.typed('NUMVISUALAPPROACHES', 'Non-instrument approaches', flight.visualApproaches, 'POSINTEGER');
    // The approaches with their airport, runway and Go Around (0.11), after the airports (SafeLog's runways come from the
    // flight's airports); they set the Non-Instrument count themselves
    await wait(200);
    await fill.approaches(flight.approaches);

    fill.typed('NIGHTTIME', 'Night', flight.night);
    fill.typed('FAATPF___A', 'PIC', flight.pic);
    fill.typed('INSTRUCTORFLYING', 'Instructor flying', flight.instructor);
    fillLabelledTimes(fill, flight);

    fill.bool('FAABOOL___B', 'Training', flight.training);
    fill.bool('FAABOOL___H', 'Gavekorttur', flight.giftCard);
    fill.bool('FAABOOL___I', 'Right seat', flight.rightSeat);
    fill.bool('FAABOOL___M', 'No rental fee', flight.noRentalFee);

    // Flight data, from the track as Makani works it out
    fill.typed('FAAMONEY___W', 'Track distance (nm)', flight.distanceNm);
    fill.text('FAATEX___C', 'Max altitude (ft)', flight.altitudeMaxFt);
    fill.text('FAATEX___D', 'Average altitude (ft)', flight.altitudeAverageFt);
    fill.text('FAATEX___E', 'Max ground speed (kts)', flight.speedMaxKt);
    fill.text('FAATEX___F', 'Average ground speed (kts)', flight.speedAverageKt);
    // Squawks (Hours 2.253.0): the codes as the logbook writes them, «4114, 7000»
    fill.text('FAATEX___H', 'Squawks', Array.isArray(flight.squawks) && flight.squawks.length > 0 ? flight.squawks.join(', ') : undefined);

    // Instruction
    fill.text('FAATEX___J', 'Student certificate type', flight.certificate);
    fill.text('FAATEX___M', 'Student course', flight.course);
    fill.text('FAATEX___K', 'Student lesson', flight.lesson);
    fill.text('FAATEX___L', 'Operating school', flight.school);
    fill.typed('FAAMONEY___B', 'Amount earned', flight.amountEarned);

    // The free texts: Weather Conditions (type 4) and Links (type 8, SafeLog's «Instrument Approaches»)
    const freeTexts = {
        weather: fill.freeText(4, 'Weather Conditions', flight.weather),
        links: fill.freeText(8, 'Links', Array.isArray(flight.links) ? flight.links.join('\n') : undefined)
    };
    // 0.12: the other free texts as typed in on Hours' draft, several lines each (SafeLog's type ids: Comments 1, Route 0,
    // Journal 3, Aircraft / System Problem 7)
    NOTE_TEXTS.forEach(({ key, typeId, label }) => {
        freeTexts[key] = fill.freeText(typeId, label, flight[key]);
    });

    showHoursPanel(flight, fill.filled, fill.missing, freeTexts, { lines: fill.approachLines, kept: fill.approachesKept });
    console.log('Safelog Enhancements: filled in the flight from Hours', { filled: fill.filled, missing: fill.missing });
};

// SafeLog's own link to «New flight», from its menu
const newFlightLink = () => Array.from(document.querySelectorAll('a[href]')).find((a) => /(^|\/)SingleFlight\.aspx$/i.test(a.getAttribute('href') || ''));

// On a page without the flight form, a flight waiting from Hours is taken to SafeLog's «New flight». Not on the flight
// page itself, where the form may simply not be drawn yet (whenFormIsReady waits for it).
const goToNewFlight = () => {
    if (window.top !== window.self || !readStoredFlight()) return;
    if (document.getElementById(FORM_TABLE_ID) || /SingleFlight\.aspx$/i.test(window.location.pathname)) return;

    const link = newFlightLink();
    if (link) {
        window.location.href = link.href;
    }
};

const enhance = () => {
    console.log('Safelog Enhancements: form found, doing work');

    quietenTextFields();
    relabelEtcText();

    if (isNewFlight()) {
        setNewFlightDefaults();

        const stored = readStoredFlight();
        if (stored) {
            if (stored.fills >= HOURS_MAX_FILLS) {
                console.warn('Safelog Enhancements: the flight from Hours has been filled in enough times; not again');
                forgetFlight();
            } else {
                fillFromHours(stored);
            }
        }
    } else if (readStoredFlight()) {
        // An existing flight is open: go to a new one for the flight from Hours
        const link = newFlightLink();
        if (link) window.location.href = link.href;
    }
};

// The flight form can show up after the script has started, so wait for it (but not forever)
const whenFormIsReady = (callback, timeoutMs = 15000) => {
    if (document.getElementById(FORM_TABLE_ID)) {
        callback();
        return;
    }

    const observer = new MutationObserver(() => {
        if (document.getElementById(FORM_TABLE_ID)) {
            observer.disconnect();
            clearTimeout(timer);
            callback();
        }
    });

    const timer = setTimeout(() => observer.disconnect(), timeoutMs);

    observer.observe(document.documentElement, { childList: true, subtree: true });
};

(function () {
    'use strict';

    console.log('Starting Safelog Enhancements');

    takeFlightFromAddress();

    // Hours opens SafeLog's front page; once that page is there, a waiting flight is taken to «New flight»
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setTimeout(goToNewFlight, 500));
    } else {
        setTimeout(goToNewFlight, 500);
    }

    whenFormIsReady(enhance);
})();
