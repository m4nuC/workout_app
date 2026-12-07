# Workout App — Product spec (v1)

Personal, single-user web app to design workouts on a computer and run them on a
phone at the gym. English UI, metric units (kg, km, m). **No heart-rate tracking
in v1** (intensity targets are text labels only).

Four parts: **Library**, **Builder**, **Planner**, **Player**. Plus history.

Principles
- One data model for strength, cardio, mobility, yoga, climbing: disciplines
  differ only in what a set measures.
- At the gym every action is one tap, large controls; planned values are
  prefilled, the user only corrects what differed.
- Local-first: fully usable with no network; syncs with Supabase when online.

## 1. Exercise library

Exercise fields: name; category (Strength, Cardio, Mobility, Yoga, Climbing,
Other — editable list); tracking mode; short description (cues, setup); media
(several images/videos uploaded from phone camera or computer, plus optional
video link e.g. YouTube); free tags / equipment; for weighted: max weight (kg)
and load increment (default 2.5 kg); for holds: optional "per side".

Library screen: searchable list, filter by category and tag. Exercise page:
media, description, personal records, history list (newest first), chart of the
key metric over time. Ships with a small editable starter set.

## 2. Tracking modes

| Mode (`id`) | Examples | Planned per set | Recorded per set |
| --- | --- | --- | --- |
| Weighted (`weighted`) | Squat, bench | reps, weight | reps, weight, optional RPE 1–10 |
| Bodyweight reps (`reps`) | Push-ups | reps | reps |
| Steady by distance (`distance`) | Row 2000 m | distance | final time (pace derived) |
| Steady by duration (`duration`) | 1 h elliptical | duration, optional intensity label | distance, calories, avg watts (all optional) |
| Timed hold (`hold`) | Plank, yoga pose | duration, optional per side | completed, actual duration |
| Climbing (`climb`) | Boulder, route | grade, attempts | grade, attempts, sent or not |

Intervals are not a mode: they are a `duration` (or `distance`) exercise planned
as several timed sets with rest between (e.g. 4 × 4 min airbike, 3 min active
rest). All modes also store work time, rest time, and a free note. Intensity
target = free label ("easy", "zone 2", "85–95 % HRmax").

## 3. Weighted exercises — progression

User enters: max weight (on the exercise), number of working sets, number of
warm-up sets, progression scheme. The app computes every set's weight.

| Scheme | Behaviour | Default example (max 100 kg, 4 sets) |
| --- | --- | --- |
| Flat | same weight each set | 80 / 80 / 80 / 80 |
| Progressive | weight rises, reps fall | 70×10, 75×8, 80×6, 85×4 |
| Degressive | heaviest first, then lighter, more reps | 85×4, 80×6, 75×8, 70×10 |
| Pyramid | up to a top set then back down | 70×8, 80×5, 85×3, 75×6 |
| Custom | user types % and reps per set | any |

Rules
- A scheme = list of (% of max, reps). Start/end % and reps are adjustable per
  block; the above are defaults.
- Warm-up sets generated below the first working set (e.g. 40 %, 60 %, 80 % of
  its weight, falling reps). Logged, but excluded from records and volume.
- Weights rounded to the exercise's load increment.
- Any computed weight/reps can be overridden in the builder or live in the player.
- Max weight = 1RM typed by hand, or estimate from logged sets (Epley:
  `w × (1 + reps/30)`). When a logged set implies a higher max the app
  *proposes* the update (never silent).
- If every working set hit its reps, the next session proposes +1 increment.

## 4. Workout builder

Workout = ordered list of blocks; block = one exercise with its sets.
- Add block: pick exercise, set number of sets and per-set targets per mode.
- Rest: per block, rest between sets and rest after block. Rest may be "active"
  with its own intensity label (e.g. easy pedalling).
- Groups: consecutive blocks grouped as superset/circuit repeated N rounds with
  rest between rounds.
- Reorder (drag), duplicate block, duplicate workout.
- Estimated duration at top (work targets + rests; rep sets use an estimate).
- Notes per workout and per block.
- Interval presets fill a block in one tap: Norwegian 4×4, Tabata, EMOM.

A workout is a template. Running it creates a **session** storing what actually
happened; the template is unchanged. A session can also be started empty and
built on the fly at the gym (add exercises as you go).

## 5. Planning

- Recurring rule: workout + weekdays + repeat interval (every N weeks) + start
  date + optional end date. E.g. Strength A every Mon and Thu.
- One-off: a workout planned on one date.
- Override for one day: skip the occurrence, replace with another workout, or
  move to another date. Rule and other days untouched.
- Editing a rule applies from today onward; past days keep what was planned/done.

**Today** screen (home): today's planned workout(s) with Start button, what's
next this week, resume banner if a session is in progress. Any workout can also
be started from the workout list.

**Calendar**: planned workouts on future days, completed sessions on past days;
a past planned day without a session shows as missed. Tap a day → its plan
(with override actions) or its session.

## 6. Player (phone)

Shows one thing at a time: current set or current rest.

Work
- Exercise name, set n of N, target, and "last time" (most recent performance
  of this exercise).
- Fixed-duration sets: countdown, end automatically. Other sets: stopwatch, end
  on **Done** tap.
- Tap exercise name → description and media.

Rest
- Full-screen countdown starts automatically when a set ends; next set preview.
- +15 s, −15 s, Skip. At zero keeps counting in red (overrun visible + logged).
  Exception: when the next set is a fixed-duration set in an auto-advancing
  interval block, rest ends automatically and the next set starts.
- Result form for the set just finished, prefilled with the plan; user corrects
  weight/reps/time/distance etc.

Throughout
- Sound cues 3-2-1 before each automatic transition and at end of rest; audible
  over music (Web Audio beeps; unlock audio on the Start tap for iOS).
- Screen stays awake (Wake Lock). Timers derive from clock timestamps so they
  survive phone lock / reload.
- Total elapsed, pause/resume, skip set, skip block, end workout.
- An interrupted session can be resumed (state persisted locally).

End: summary — total duration, work vs rest time, results per exercise, new
records, proposals (max weight update, +increment next time), session note.

## 7. History & progress

Sessions are saved, can be reopened, edited, deleted.
- Calendar / session list by date with duration and category.
- Exercise page: all past performances, chart of key metric.

| Mode | Charted | Records |
| --- | --- | --- |
| weighted | top set weight, est. 1RM, volume | heaviest weight, best est. 1RM, most reps at a weight |
| reps | best set, total reps | most reps in a set |
| distance | time per standard distance | best time per distance |
| duration | distance or avg watts for the duration | longest distance in a duration |
| hold | longest hold | longest hold |
| climb | hardest grade sent | hardest grade sent |

Export all data as JSON (and CSV of set logs) from Settings.

## 8. First workout (seeded)

"Elliptical + Norwegian 4×4", ~1 h 40. Exercises: Elliptical (`duration`),
Airbike (`duration`).

1. Elliptical — 1 × 60 min, intensity "Easy, zone 2".
2. Airbike warm-up — 1 × 10 min, "Easy, building".
3. Airbike 4×4 — 4 × 4 min at "85–95 % HRmax", 3 min **active** rest
   ("easy pedalling") between sets.
4. Airbike cool-down — 1 × 5 min, "Easy".

Every step is a countdown that auto-advances with 3-2-1 beeps, so the phone can
sit on the console untouched. Results typed during rests or at the end.
