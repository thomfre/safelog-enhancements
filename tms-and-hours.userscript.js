// ==UserScript==
// @name         LimaNovember.Aero - TMS and Hours
// @namespace    https://limanovember.aero/
// @version      0.1.0
// @description  Mark in TMS what was ticked on the kneeboard in Hours, and send what is left of a lesson back to Hours
// @icon         https://limanovember.aero/images/icon.png
// @author       thomfre
// @match        https://tms.nlf.no/*
// @match        https://tmsdev.nlf.no/*
// @grant        none
// @run-at       document-start
// @downloadURL  https://raw.githubusercontent.com/thomfre/safelog-enhancements/main/tms-and-hours.userscript.js
// @updateURL    https://raw.githubusercontent.com/thomfre/safelog-enhancements/main/tms-and-hours.userscript.meta.js
// ==/UserScript==

// The two ways between Hours (hours.limanovember.aero) and TMS (README, «TMS and Hours»):
//
// - Hours opens a lesson in TMS with the exercises ticked on the kneeboard in the address, after #hours=. A small panel lists them, each with the lowest grade TMS asks for on
//   that exercise chosen beforehand (min_grade in TMS' own answer), to be changed or left out. Nothing is sent before «Set … in TMS», and a grade that is there already is
//   never changed. It is sent as TMS' own page sends it: setExerciseGrade, one at a time, and read back afterwards.
// - «Send what is left to Hours» opens Hours' page «From TMS» with what TMS has not passed yet: the exercises' numbers, and nothing about how anything went. No grade, no
//   comment, no name and nothing about the student is ever sent there.
//
// What stands after # in an address is never sent to a server. TMS' answers are only read here in the page, and nothing of them is kept.

(() => {
    'use strict';

    const HOURS = 'https://hours.limanovember.aero/students/from-tms';
    const KEPT = 'hours-in-tms';
    const HOUR = 60 * 60 * 1000;
    // The grades TMS asks for in its programmes; another one it asks for is added where it does
    const GRADES = ['D', '1', '2', '3'];
    const NUMBER = /^\d{1,2}\.\d{1,2}$/;

    // ---------------------------------------------------------------------------------------------------------
    // What Hours handed over: { v: 1, enrolment, lessons: [{ id, day, done: ['12.1', 'Utkikk'] }] }

    const whole = (n) => Number.isSafeInteger(n) && n > 0;
    const unpacked = (text) => {
        try {
            const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
            return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        } catch {
            return undefined;
        }
    };
    const packed = (x) =>
        btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(x))))
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '');
    const isHanded = (x) =>
        !!x &&
        x.v === 1 &&
        whole(x.enrolment) &&
        Array.isArray(x.lessons) &&
        x.lessons.length > 0 &&
        x.lessons.length <= 60 &&
        x.lessons.every(
            (l) =>
                !!l &&
                whole(l.id) &&
                /^\d{4}-\d{2}-\d{2}$/.test(l.day) &&
                Array.isArray(l.done) &&
                l.done.every((d) => typeof d === 'string' && d.length <= 300)
        );

    // Kept in this tab alone, for an hour, with the lesson's address: TMS may ask him to log in first, and open somewhere else after that
    const keep = (handed) => {
        try {
            if (handed) {
                sessionStorage.setItem(KEPT, JSON.stringify({ at: Date.now(), handed, path: window.location.pathname }));
            } else {
                sessionStorage.removeItem(KEPT);
            }
        } catch {
            // (then it is gone with the page)
        }
    };
    const kept = () => {
        try {
            const { at, handed, path } = JSON.parse(sessionStorage.getItem(KEPT) || '{}');
            return at > Date.now() - HOUR && isHanded(handed) ? { handed, path } : {};
        } catch {
            return {};
        }
    };
    const takeFromAddress = () => {
        const match = /^#hours=([A-Za-z0-9_-]+)$/.exec(window.location.hash);
        if (!match) {
            return false;
        }
        history.replaceState(history.state, '', window.location.pathname + window.location.search);
        const handed = unpacked(match[1]);
        keep(isHanded(handed) ? handed : undefined);
        return true;
    };

    // ---------------------------------------------------------------------------------------------------------
    // TMS' own answers

    const lessonAddress = (enrolment, id) => `/api/v1/enrolment/${enrolment}/lesson/${id}`;
    const readLesson = async (enrolment, id) => {
        const r = await fetch(lessonAddress(enrolment, id), { credentials: 'same-origin', headers: { Accept: 'application/json, text/plain, */*' } });
        if (!r.ok) {
            throw new Error(r.status === 401 || r.status === 403 ? 'TMS does not let you read it: are you logged in?' : `TMS answered ${r.status}`);
        }
        const x = await r.json().catch(() => undefined);
        if (!x || !x.lesson || x.lesson.id !== id || !Array.isArray(x.exercises)) {
            throw new Error('TMS did not answer as expected: are you logged in?');
        }
        // Only what is used, so nothing about the student stays here
        const { title, in_progress: begun, passed_exercises_count: passedCount } = x.lesson;
        return {
            id,
            title: String(title ?? ''),
            begun: begun === true || passedCount > 0 || x.exercises.some((e) => e.grade !== null && e.grade !== undefined),
            exercises: x.exercises.map((e) => ({
                id: e.id,
                number: String(e.number ?? '').trim(),
                title: String(e.title ?? '').trim(),
                asks: e.min_grade ?? null,
                has: e.grade ?? null,
                passed: e.passed === true,
                // Not one to be brought along: optional, or brought along from another lesson, whose own page has it
                extra: e.optional === true || e.additional_exercise === true || e.curriculum === false
            }))
        };
    };
    const setGrade = async (enrolment, lesson, exercise, grade) => {
        const r = await fetch(`/api/v1/enrolment/${enrolment}/data`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { Accept: 'application/json, text/plain, */*', 'Content-Type': 'application/json' },
            body: JSON.stringify([
                {
                    op: 'setExerciseGrade',
                    enrolment_id: enrolment,
                    exercise_id: exercise,
                    grade,
                    timestamp: new Date().toISOString(),
                    lesson_id: lesson,
                    changelog_id: crypto.randomUUID()
                }
            ])
        });
        if (!r.ok) {
            throw new Error(`TMS answered ${r.status}`);
        }
    };

    // An exercise as the kneeboard names it: by its number, else its name
    const plain = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim();
    const named = (lesson, name) => lesson.exercises.find((e) => e.asks !== null && (NUMBER.test(name) ? e.number === name : plain(e.title) === plain(name)));

    // What is left of a lesson: the exercises of its own with a number that are not passed. Those without one (the preparation, the checklists, the radio, the lookout) are in
    // every lesson, so there is nothing to bring along
    const leftOf = (lesson) => lesson.exercises.filter((e) => !e.extra && !e.passed && e.asks !== null && e.number && e.number !== '***');
    const forHours = (enrolment, lessons, dayOf) => ({
        v: 1,
        site: window.location.hostname,
        enrolment,
        lessons: lessons
            .filter((l) => l.begun)
            .map((l) => {
                const left = leftOf(l).map((e) => (NUMBER.test(e.number) ? e.number : e.id));
                return { id: l.id, done: left.length === 0, left: [...new Set(left)], day: dayOf(l.id) ?? null };
            }),
        untouched: lessons.filter((l) => !l.begun).map((l) => l.id)
    });

    // ---------------------------------------------------------------------------------------------------------
    // The panel, in a shadow of its own, so neither TMS' styles nor its script meet it

    const STYLE = `
        :host { all: initial; }
        .panel { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; box-sizing: border-box; width: min(430px, calc(100vw - 32px)); max-height: 72vh; overflow: auto;
            padding: 12px 14px; border-radius: 10px; border: 1px solid #b9c3cf; background: #ffffff; color: #16202b; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.28);
            font: 14px/1.4 system-ui, sans-serif; }
        .tab { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; }
        h2 { margin: 0; font-size: 15px; flex: 1; }
        h3 { margin: 12px 0 4px; font-size: 14px; }
        p { margin: 6px 0; }
        ul { margin: 0; padding: 0; list-style: none; }
        li { display: flex; align-items: center; gap: 8px; padding: 5px 0; border-top: 1px solid #dfe5eb; }
        li > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
        .top { display: flex; align-items: center; gap: 8px; }
        .soft { color: #566473; }
        .bad { color: #a32100; }
        .good { color: #1c6b2f; }
        .grades { display: flex; gap: 3px; flex-shrink: 0; }
        button, a.button { font: inherit; min-width: 34px; min-height: 34px; padding: 4px 10px; border: 1px solid #8796a5; border-radius: 7px; background: #ffffff; color: inherit; cursor: pointer;
            text-decoration: none; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; }
        .grades button { padding: 2px; }
        button[aria-pressed='true'], .main { background: #1559a6; border-color: #1559a6; color: #ffffff; font-weight: 700; }
        button:disabled { opacity: 0.5; cursor: default; }
        button:focus-visible, a:focus-visible { outline: 3px solid #f0a000; outline-offset: 1px; }
        .ways { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
        @media (prefers-color-scheme: dark) {
            .panel { background: #18222d; color: #e8eef4; border-color: #3b4a59; }
            li { border-color: #2f3d4b; }
            button, a.button { background: #223040; border-color: #607284; }
            button[aria-pressed='true'], .main { background: #2f7fd6; border-color: #2f7fd6; }
            .soft { color: #a9b7c5; } .bad { color: #ff9d80; } .good { color: #86d99b; }
        }
    `;
    // Text only ever as text: what TMS answers never becomes HTML here
    const el = (tag, of = {}, ...inside) => {
        const node = document.createElement(tag);
        Object.entries(of).forEach(([k, v]) => {
            if (k.startsWith('on')) {
                node.addEventListener(k.slice(2), v);
            } else if (v === true) {
                node.setAttribute(k, '');
            } else if (v !== false && v !== undefined && v !== null) {
                node.setAttribute(k, v);
            }
        });
        node.append(...inside.flat().filter((x) => x !== undefined && x !== null && x !== false && x !== ''));
        return node;
    };
    let host;
    const draw = (...nodes) => {
        if (!host) {
            host = el('div', { id: 'hours-in-tms' });
            const root = host.attachShadow({ mode: 'open' });
            try {
                // (a page's policy may refuse a style element, never this)
                const sheet = new CSSStyleSheet();
                sheet.replaceSync(STYLE);
                root.adoptedStyleSheets = [sheet];
            } catch {
                root.append(el('style', {}, STYLE));
            }
            root.append(el('div'));
        }
        if (!host.isConnected && document.body) {
            document.body.append(host);
        }
        host.shadowRoot.lastElementChild.replaceChildren(...nodes);
    };

    // Where he is in TMS: the course, and the lesson when it is one
    const place = () => {
        const m = /\/enrolment\/(\d+)(?:\/lesson\/(\d+))?(?:\/|$)/.exec(window.location.pathname);
        return m ? { enrolment: Number(m[1]), lesson: m[2] ? Number(m[2]) : undefined } : undefined;
    };

    // What the panel shows: open, the lessons read, the grade chosen for each exercise (its id → the grade, or null when it is left out), and what came of it
    let now = { key: '' };
    const wanted = () => {
        const at = place();
        const { handed, path } = kept();
        if (!at) {
            return handed && path !== window.location.pathname ? { back: path, lessons: [] } : undefined;
        }
        if (handed && handed.enrolment === at.enrolment) {
            return { ...at, handed, lessons: handed.lessons };
        }
        return at.lesson ? { ...at, lessons: [{ id: at.lesson, day: undefined, done: [] }] } : undefined;
    };

    const read = async (mine) => {
        mine.busy = 'Reading …';
        mine.problem = undefined;
        paint();
        try {
            const lessons = [];
            for (const { id } of mine.want.lessons) {
                if (now !== mine) {
                    return;
                }
                lessons.push(await readLesson(mine.want.enrolment, id));
                mine.busy = `Reading … ${lessons.length} of ${mine.want.lessons.length}`;
                paint();
            }
            mine.lessons = lessons;
        } catch (e) {
            mine.problem = e.message;
        }
        mine.busy = undefined;
        if (now === mine) {
            paint();
        }
    };

    const ticksOf = (mine, lesson) => {
        const { done } = mine.want.lessons.find((l) => l.id === lesson.id);
        const found = done.map((name) => ({ name, exercise: named(lesson, name) }));
        return { found: found.filter((x) => x.exercise).map((x) => x.exercise), unknown: found.filter((x) => !x.exercise).map((x) => x.name) };
    };
    // The lowest TMS asks for on the exercise, unless he has chosen another one or left it out
    const chosenFor = (mine, exercise) => (mine.chosen.has(exercise.id) ? mine.chosen.get(exercise.id) : exercise.asks);
    const toSet = (mine) =>
        (mine.lessons ?? []).flatMap((lesson) =>
            ticksOf(mine, lesson)
                .found.filter((e) => e.has === null && chosenFor(mine, e) !== null)
                .map((e) => ({ lesson: lesson.id, exercise: e, grade: chosenFor(mine, e) }))
        );

    const send = async (mine) => {
        const list = toSet(mine);
        const { enrolment } = mine.want;
        mine.problem = undefined;
        mine.said = undefined;
        let asked = 0;
        let skipped = 0;
        try {
            for (const id of [...new Set(list.map((x) => x.lesson))]) {
                // Read once more first: what he has set on the page meanwhile is not to be changed
                const before = await readLesson(enrolment, id);
                for (const { exercise, grade } of list.filter((x) => x.lesson === id)) {
                    if (before.exercises.find((e) => e.id === exercise.id)?.has !== null) {
                        skipped += 1;
                        continue;
                    }
                    mine.busy = `Setting ${asked + 1} of ${list.length} …`;
                    paint();
                    await setGrade(enrolment, id, exercise.id, grade);
                    asked += 1;
                }
            }
        } catch (e) {
            mine.problem = `${e.message}. It stopped there.`;
        }
        // What TMS has now is what counts, not what was sent
        const problem = mine.problem;
        await read(mine);
        mine.problem = problem ?? mine.problem;
        const there = (mine.lessons ?? []).flatMap((l) => l.exercises);
        const set = list.filter((x) => there.find((e) => e.id === x.exercise.id)?.has === x.grade).length;
        if (mine.lessons && !mine.problem && set < asked) {
            mine.problem = `${asked} were sent, and TMS has ${set} of them.`;
        }
        mine.said = `${set} set in TMS.${skipped > 0 ? ` ${skipped} had a grade already.` : ''}`;
        mine.set = set > 0;
        paint();
    };

    const exerciseLine = (mine, exercise) => {
        const name = `${exercise.number && exercise.number !== '***' ? `${exercise.number} ` : ''}${exercise.title}`;
        if (exercise.has !== null) {
            return el(
                'li',
                { 'data-exercise': exercise.id, 'data-is': 'has' },
                el('span', {}, name),
                el('span', { class: 'soft', style: 'flex: 0 0 auto' }, `has ${exercise.has}`)
            );
        }
        const chosen = chosenFor(mine, exercise);
        const grades = [...new Set([...GRADES, exercise.asks])];
        return el(
            'li',
            { 'data-exercise': exercise.id, 'data-is': chosen ?? 'left-out' },
            el('span', {}, name, ' ', el('span', { class: 'soft' }, chosen === null ? '(left out)' : `(TMS asks for ${exercise.asks})`)),
            el(
                'div',
                { class: 'grades', role: 'group', 'aria-label': `The grade for ${name}` },
                grades.map((g) =>
                    el(
                        'button',
                        {
                            type: 'button',
                            'aria-pressed': String(chosen === g),
                            title: chosen === g ? 'Press again to leave it out' : `Set ${g}`,
                            disabled: !!mine.busy,
                            onclick: () => {
                                mine.chosen.set(exercise.id, chosen === g ? null : g);
                                paint();
                            }
                        },
                        g
                    )
                )
            )
        );
    };

    const lessonPart = (mine, lesson) => {
        const { found, unknown } = ticksOf(mine, lesson);
        const left = leftOf(lesson);
        const ticked = found.length + unknown.length > 0;
        return el(
            'section',
            { 'data-lesson': lesson.id },
            el('h3', {}, lesson.title),
            ticked && el('p', { class: 'soft' }, 'Ticked on the kneeboard, with the lowest grade TMS asks for on each:'),
            found.length > 0 &&
                el(
                    'ul',
                    {},
                    found.map((e) => exerciseLine(mine, e))
                ),
            unknown.length > 0 && el('p', { class: 'bad', 'data-unknown': true }, `Not found in this lesson in TMS: ${unknown.join(', ')}`),
            el(
                'p',
                { class: 'soft', 'data-left': lesson.begun ? left.length : 'untouched' },
                !lesson.begun
                    ? 'TMS has nothing on this lesson yet.'
                    : left.length === 0
                      ? 'Nothing left of it.'
                      : `Left: ${left.map((e) => e.number).join(', ')}`
            )
        );
    };

    const close = () => {
        keep(undefined);
        now = { key: '' };
        look();
        if (!now.want) {
            paint();
        }
    };

    const paint = () => {
        const mine = now;
        if (!mine.want) {
            draw();
            return;
        }
        if (mine.want.back) {
            draw(el('div', { class: 'tab' }, el('a', { class: 'button main', 'data-back': true, href: mine.want.back }, 'Hours: to the lesson')));
            return;
        }
        if (!mine.open) {
            draw(
                el(
                    'div',
                    { class: 'tab' },
                    el(
                        'button',
                        {
                            type: 'button',
                            class: 'main',
                            'data-open': true,
                            onclick: () => {
                                mine.open = true;
                                void read(mine);
                            }
                        },
                        'Hours'
                    )
                )
            );
            return;
        }
        const { lessons, busy, want } = mine;
        const list = lessons && !busy ? toSet(mine) : [];
        const dayOf = (id) => want.lessons.find((l) => l.id === id)?.day;
        const some = lessons && lessons.length > 0 && (want.lessons.length > 1 || lessons.some((l) => l.begun));
        const focus = host?.shadowRoot.activeElement?.closest('[data-exercise]')?.getAttribute('data-exercise');
        const scrolled = host?.shadowRoot.querySelector('.panel')?.scrollTop ?? 0;
        draw(
            el(
                'div',
                { class: 'panel', role: 'region', 'aria-label': 'Hours' },
                el(
                    'div',
                    { class: 'top' },
                    el('h2', {}, want.handed?.lessons.some((l) => l.done.length > 0) ? 'From the kneeboard' : 'What is left, for Hours'),
                    el('button', { type: 'button', 'data-close': true, onclick: close }, 'Close')
                ),
                (lessons ?? []).map((l) => lessonPart(mine, l)),
                el('p', { 'aria-live': 'polite', class: busy ? 'soft' : 'good', 'data-said': true }, busy ?? mine.said ?? ''),
                mine.problem && el('p', { class: 'bad', role: 'alert', 'data-problem': true }, mine.problem),
                el(
                    'div',
                    { class: 'ways' },
                    list.length > 0 &&
                        el(
                            'button',
                            { type: 'button', class: 'main', 'data-set': list.length, onclick: () => void send(mine) },
                            `Set ${list.length === 1 ? 'one' : list.length} in TMS`
                        ),
                    mine.set &&
                        !busy &&
                        el('button', { type: 'button', 'data-anew': true, onclick: () => window.location.reload() }, 'Load the page anew to see them'),
                    some &&
                        !busy &&
                        el(
                            'a',
                            {
                                class: `button${list.length > 0 ? '' : ' main'}`,
                                target: '_blank',
                                rel: 'noopener noreferrer',
                                'data-to-hours': true,
                                href: `${HOURS}#${packed(forHours(want.enrolment, lessons, dayOf))}`
                            },
                            'Send what is left to Hours'
                        ),
                    !busy && !lessons && el('button', { type: 'button', 'data-again': true, onclick: () => void read(mine) }, 'Try again')
                )
            )
        );
        // Drawn anew at each press: where he was stays
        const panel = host.shadowRoot.querySelector('.panel');
        panel.scrollTop = scrolled;
        if (focus) {
            panel.querySelector(`[data-exercise="${focus}"] button[aria-pressed='true'], [data-exercise="${focus}"] button`)?.focus({ preventScroll: true });
        }
    };

    // TMS changes page without loading anew, so where he is is looked at now and then
    const look = () => {
        const want = wanted();
        const key = want ? `${want.back ?? want.enrolment}|${want.handed ? 'handed' : want.lesson}|${JSON.stringify(want.lessons)}` : '';
        if (key === now.key && (!want || host?.isConnected)) {
            return;
        }
        if (key !== now.key) {
            now = { key, want, open: !!want?.handed, chosen: new Map() };
            if (now.open) {
                void read(now);
                return;
            }
        }
        paint();
    };

    takeFromAddress();
    const begin = () => {
        look();
        setInterval(look, 1000);
        window.addEventListener('hashchange', () => {
            if (takeFromAddress()) {
                now = { key: '' };
                look();
            }
        });
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', begin);
    } else {
        begin();
    }
})();
