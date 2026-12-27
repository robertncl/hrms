# Hrms

This project uses [Angular CLI](https://github.com/angular/angular-cli) version 22.2.

Run `npm install` first. The commands below use the project's local Angular CLI through `npm run` or `npx ng`. A bare `ng` may resolve to a different program: on Debian/Ubuntu, `/usr/bin/ng` is the `ng-common` text editor.

## Demo

ACME People runs as a self-contained demo: an in-browser mock API (`src/app/demo/`) serves the sample data below, so no backend is needed. Start the dev server (`npm start`), open `http://localhost:4200/` and sign in as any of these accounts. The password is `demo` for all of them, and the sign-in page lists them so you can pick one with a click.

| Account | Signs in as | User type | What they can do |
| --- | --- | --- | --- |
| `admin@acme.com` | Alex Morgan | HR Administrator | Everything, including changing private details, pay and equity, and removing people. |
| `lead@acme.com` | Olivia Bennett | Team Lead | For the people who report to her, directly or through another manager: approves time off, assigns training, writes performance reviews and sets goals, sees pay and equity and proposes salary changes for HR to decide, and edits their job title, department, role, level, location and manager, but not their private details. Also runs hiring. Can't add or remove people or change the course catalog. |
| `recruiter@acme.com` | Priya Shah | Recruiter | Runs hiring (jobs, candidates and offers, which HR approves), adds new hires to People, and runs onboarding and offboarding. Can't edit or remove people, approve time off or assign training. |
| `learning@acme.com` | Jordan Ellis | Learning Coordinator | Owns the course catalog and assigns training to anyone. Read-only everywhere else, with no access to Hiring. |
| `employee@acme.com` | Charlotte Dubois | Employee | Self-service: books and withdraws her own time off, sees her own leave balances, pay and equity, keeps her own goals, writes her self review, records progress on her own training, and sees her own private details. Read-only directory, no Hiring. |

Olivia Bennett and Charlotte Dubois are also people in the directory (Charlotte reports to Olivia), so their accounts see "their own" time off and training. The other three are HR and talent staff, who aren't in the directory, so they have no time off or training of their own.

The accounts used to be `admin@hrms.demo` and `lead@hrms.demo`. Signing in with an old address now tells you which `@acme.com` account to use instead. If you registered your own account on the registration page, it signs in as an HR Administrator.

Sign-ins work the way a real API's should:

- **Sessions:** a token is 32 random bytes that the API looks up in its own list of sessions. It says nothing about the account, and the list keeps only a hash of it. A session lasts 12 hours, and signing out ends it at once. If it runs out while a page is open, the next request returns you to sign-in, which says why.
- **Passwords:** a registered account needs a valid email address and a password of 8 to 128 characters. The demo keeps only a salted PBKDF2-SHA256 hash of the password, never the password itself.
- **Wrong passwords:** after five wrong passwords for one address, that address can't sign in for five minutes. Reloading the page or opening another tab doesn't lift the lock.

### What each user type is allowed to do

Each user type is a set of permissions (`ROLE_PERMISSIONS` in `src/app/demo/demo-data.ts`). The screens hide whatever a role can't do, and the demo API refuses it with a `403` ("Your role can't approve time off.") in case anything slips through.

| Permission | HR Administrator | Team Lead | Recruiter | Learning Coordinator | Employee |
| --- | :-: | :-: | :-: | :-: | :-: |
| See People and profiles (`ViewEmployees`) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Add people (`CreateEmployee`) | ✓ | | ✓ | | |
| Edit job title, department, role, level, location, start date and manager (`EditEmployeeGeneralDetails`) | ✓ | ✓ | | | |
| Edit name, work email, phone and personal email (`EditEmployeePrivateDetails`) | ✓ | | | | |
| Remove people (`DeleteEmployee`) | ✓ | | | | |
| Approve, decline and book time off for other people (`ApproveTimeOff`) | ✓ | ✓ | | | |
| Hire: jobs, candidates and offers (`ManageHiring`) | ✓ | ✓ | ✓ | | |
| Assign training and track other people's progress (`AssignTraining`) | ✓ | ✓ | | ✓ | |
| Create, edit and delete courses (`ManageCourses`) | ✓ | | | ✓ | |
| Act for anyone in the company, not only your own reports (`OrgWideAccess`) | ✓ | | | ✓ | |
| See other people's pay and equity, and propose salary changes (`ViewCompensation`) | ✓ | ✓ | | | |
| Change salaries, decide proposals, grant equity, and set pay bands and the share price (`ManageCompensation`) | ✓ | | | | |
| Write the manager's side of reviews, and set other people's goals (`ReviewPerformance`) | ✓ | ✓ | | | |
| Start and close review cycles (`ManagePerformance`) | ✓ | | | | |
| Start onboarding and offboarding, and do HR's checklist tasks (`ManageJourneys`) | ✓ | | ✓ | | |
| Read the audit log (`ViewAuditLog`) | ✓ | | | | |
| File and remove anyone's documents, and publish policies (`ManageDocuments`) | ✓ | | | | |
| Write, open and close surveys, and read results with comments at any time (`ManageSurveys`) | ✓ | | | | |
| Run benefits enrollment, and see and record anyone's benefits and dependants (`ManageBenefits`) | ✓ | | | | |

Without `ApproveTimeOff`, people book time off only for themselves and can withdraw a request while it's still pending. Without `AssignTraining`, they see and update only their own training. Private details (phone and personal email) are shown only to HR and to the person themselves, and the API leaves them out of everyone else's responses. Time off works the same way: everyone sees who is away or waiting to be, and when, but the reason (the type of leave and the comment) and any declined request go only to the person and whoever approves their leave. Everyone else sees "Away until 28 Dec", and the API leaves the reason out of what it sends them. Training too: an enrollment goes only to the person and whoever assigns their training, and everyone else gets each course's totals.

A permission says what someone can do; `OrgWideAccess` says for whom. Without it, editing people, deciding time off and assigning training reach only the people in your reporting line: your direct reports and everyone below them, never yourself. So the Team Lead can't approve her own time off or act for the Design and Quality team, and the API answers `403` ("You can only do this for people who report to you.") if she tries. The rule lives in `src/app/shared/functions/org.ts` and is applied by both the screens and the demo API.

### Leave balances

Leave is counted in working days: weekends and the public holidays of the person's office (London, Lisbon or Berlin; remote people follow London) cost nothing. The holiday calendar in `src/app/shared/functions/leave.ts` covers 2026 and 2027 and needs extending each year.

| Leave type | Days a year |
| --- | --: |
| Vacation | 25 |
| Sick leave | 10 |
| Personal (`Other`) | 3 |
| Maternity and paternity leave | No limit |

Contract staff have no allowance: they can book unpaid time off (`Other`) only.

Someone who joins part-way through a year gets a proportional share for that year. What is left is the allowance less approved days and days still waiting for a decision. The Time off page shows your own balances and what a request would cost before you send it, and a profile shows that person's balances to them, their lead and HR. The API refuses a booking or an approval that would go over the balance with a `422` that says how many days are left.

### Org chart

People › Org chart shows the reporting lines as a tree: each manager with their direct reports, how many people are in their whole team, and who is away today. Teams collapse and expand, and searching by name, job title or department narrows the chart to the matches and the managers above them. A profile's **See in org chart** link opens the chart at that person. Everyone signed in can see it; it is built from each person's manager, so it changes as soon as someone's manager does.

### Performance

People › Performance is for goals all year round and reviews when a cycle is open.

- **Goals:** everyone keeps their own (title, how they'll know it's done, due date, progress and status: on track, at risk, off track or done). Their reviewers can add and update them too. A goal at 100% is done.
- **Review cycles:** HR starts a cycle (a name, the period it covers and two deadlines), and everyone who had started by the end of the period gets a review, with their manager as reviewer; people with no manager are reviewed by HR. One cycle is open at a time, and once HR closes it its reviews can't change.
- **Reviews** go self review → manager review → shared → acknowledged. Each side has a rating from 1 (below expectations) to 5 (outstanding), what went well and what to work on next, and can be saved as a draft before it is submitted. The manager's side opens once the self review is in, or once it's due. Submitting it shares the review, and the person then acknowledges it. A person never sees their manager's side before it is shared, and nobody sees someone else's draft: HR and a manager can each have one of their own, until one of them submits.
- **Who:** anyone with `ReviewPerformance` writes the manager's side for the people in their reporting line (everyone, for HR). Home lists the reviews waiting on you under a Reviews tab, and HR sees each cycle's progress and how shared ratings are spread across the scale, for calibration.

The rules are in `src/app/shared/functions/performance.ts`.

### Hiring, offers and contract staff

Hiring has three pages: Candidates (the board), Jobs and Contract staff.

- **Jobs** say what is being hired for: permanent or contract, how many people, where, and who they report to. Candidates are added to an open job. A job fills itself when its last opening is taken.
- **Offers** go draft → waiting for HR → approved → sent → accepted or declined. Permanent offers have a salary, checked against the pay band, and a probation period. Contract offers have an end date (at most 24 months), a day or hourly rate, and whether the person comes through an agency, their own company or directly. Anyone hiring writes them; only HR (`ManageCompensation`) approves them, or returns them with a reason, and what HR submits is approved at once. Terms can't change after approval: withdraw the offer and write another. A sent offer expires after its answer date.
- **Joining:** once they accept, the pre-start checks (different for permanent and contract) are ticked off and kept with who did them. Then **Add to People** creates the employee record, their salary or contract, and their onboarding checklist in one step.
- **Contract staff** have a contract in place of a salary, and no equity, benefits, reviews or paid leave. HR extends a contract, which adds a new term and keeps the old ones, or whoever runs onboarding starts their offboarding on the last day. Home flags contracts with 30 days or less to run. Rates are visible to whoever may see the person's pay.

The app doesn't send offers: copy the letter from the offer, send it, then mark it as sent. The rules are in `src/app/shared/functions/hiring.ts`.

### Onboarding and offboarding

People › Onboarding holds a checklist for everyone joining or leaving. Each task is due a number of days before or after their first (or last) day and falls to one owner:

- **HR:** done by anyone with `ManageJourneys` (HR and the Recruiter), who can also tick any other task, add tasks and cancel a journey.
- **Manager:** done by anyone above the person in the reporting line.
- **The person themselves:** only they can tick these.

Contract staff have shorter checklists of their own, such as raising the purchase order and approving the final timesheet. For permanent staff, onboarding runs from sending the contract a fortnight before day one to the 90-day review; offboarding from confirming the last day in writing to final pay. Adding someone to People with a start date (as the Recruiter does when a hire is onboarded) starts their onboarding by itself. A journey finishes when its last task is ticked, and reopens if one is unticked. Only one of each kind can run for a person at a time.

Home lists your tasks due within a week, or late, under a Tasks tab (whoever runs journeys sees HR's tasks there), and a profile shows the journey under way. The checklists come from the templates in `src/app/shared/functions/journeys.ts`.

### Benefits

People › Benefits is where people choose their health, dental, vision, life cover and pension.

- **Plans:** each plan is priced per coverage (just me, me and partner, me and children, family) in the person's pay currency, split into what they pay from salary and what ACME adds. Pension is a share of salary: people put in 3–10% and ACME matches up to 5%. The page totals what the person pays a month and what ACME adds.
- **When people can choose:**
  - during an open enrollment window HR sets, with changes taking effect on the window's date;
  - in their first 30 days after joining;
  - in a window HR opens after a life event (a new baby, marriage, separation, lost cover), for up to 60 days.

  The last two take effect from the next month. Outside those, choices are locked; HR can still record a change for anyone.
- **Choices are history:** a change is a new choice from its own date, never an edit, so a choice for next year shows as "From 1 January" beside today's. Coverage has to match the dependants listed (a partner, at least one child under 26, or both), and the API checks it.
- **Privacy:** only the person and HR (`ManageBenefits`) see their choices and dependants. The audit log records each choice, never the dependants' details.
- **Reminders:** during an open window, everyone who hasn't made a choice in it gets a reminder on Home, as does a new joiner with nothing chosen.

The rules are in `src/app/shared/functions/benefits.ts`.

### Engagement surveys

People › Surveys runs anonymous surveys. HR starts one from the quarterly pulse template and edits it as a draft. A survey has eight 1–5 agreement statements, the eNPS question ("How likely are you to recommend ACME as a place to work?", 0–10) and an optional comment, and can be for everyone or one department. Once HR opens it, it waits on the Home of everyone it's for until they answer, and closes on its closing day or when HR closes it.

- **Anonymity:**
  - Answers are stored without who gave them or when. The API keeps only the list of who has answered, so nobody answers twice and response rates can be counted, and it never returns that list.
  - No route returns anyone's answers, only totals.
  - Any group under 3 answers (the whole survey, or a department) is left out of the results. If the departments left out hold fewer than 3 answers between them, the next smallest is left out too, so nobody's answers can be worked out by subtraction.
  - Stored answers are shuffled each time one arrives, so their order never matches the audit log's.
  - The audit log records that someone answered, never what they said.
- **Results:**
  - HR sees results at any time: response rate, eNPS (promoters, passives, detractors), the share agreeing with each statement, a department breakdown, and comments in random order.
  - Once a survey closes, everyone it was for sees the same scores, without comments.
- **Changes:** questions and audience can only change while a survey is a draft, so answers always match the questions they were given to. Surveys people have seen are kept, never deleted.

The scoring is in `src/app/shared/functions/surveys.ts`.

### Documents

People › Documents holds two kinds of file:

- **Company policies:** everyone can see them. A policy can ask everyone to acknowledge it, and until they do it waits on their Home under Tasks. HR sees how many have acknowledged each one.
- **Personal documents:** contracts, payslips, identity documents, certificates and other files. Only the person and HR (`ManageDocuments`) can see them. HR files any of them; people file their own identity documents, certificates and other files, and can remove what they uploaded. A document can carry an expiry date, and one lapsing within 30 days shows on the person's Home (and HR's).

Uploads are checked by the API, not just the browser:

- **Allowed types:** only PDF, PNG, JPEG and plain text. The file's first bytes must match its type and its extension must match too, so a renamed HTML page or an SVG posing as text is refused.
- **Size:** files are capped at 512 KB each and 3 MB in total, because the demo keeps them in the browser.
- **Names and stamps:** the file name is stripped of folders and control characters. Who uploaded it, and when, is set by the API.

Listings never include file contents. A file is fetched on its own (`GET /documents/:id/content`) and always saved as a download, never opened in the page, and each download of a personal document is written to the audit log. The rules are in `src/app/shared/functions/documents.ts`.

### Audit log

The API writes an entry for every change it makes, every request it refuses with a `403`, and every sign-in, failed sign-in, sign-out and new account. Each entry records when it happened, who did it (name, email and role), what kind of record it touched and whose record it was, a one-line summary ("Approved time-off request for Liam Chen"), and for updates each field's value before and after.

- **What it leaves out:** passwords and file contents are never recorded. Reviews log only the step they reached, not what anyone wrote. Reads and requests turned down as invalid aren't logged.
- **Who can read it:** HR (`ViewAuditLog`) reads it at People › Audit log. They can search it, filter it by kind of record, action, person and date, see each change's fields, and export what's shown as CSV. A profile's **History** link opens the log on that person.
- **Who can change it:** nobody. `GET /audit-log` is the only route, and it holds the latest 2,000 entries. Failed sign-ins take up at most 500 of those once it is full, and attempts on an address that is already locked aren't logged, so nobody can push entries out by trying passwords.

### Compensation and equity

Compensation is a section under People (People · Projects · Compensation) for anyone with `ViewCompensation`; everyone else with a People record gets a **Your pay** section there instead, and a pay card on their own profile.

- **Salaries** are a history of changes, each with the day it takes effect and a reason (new hire, promotion, merit increase, market adjustment or correction). Today's salary is the latest approved change already in effect. HR's changes are recorded at once. A lead's change is a proposal: it waits on HR's Home queue (and the Compensation page) until HR approves or declines it, and the lead can withdraw it meanwhile. Nobody proposes their own raise.
- **Pay bands** set a minimum and maximum for each role and level, in pounds and in euros. London and remote people are paid in pounds, Lisbon and Berlin in euros, and pay totals are never added across currencies. The compa-ratio is salary over the band midpoint: 1.00 is the market rate. The overview flags anyone below or above their band. Everyone can see the bands; only HR changes them.
- **Equity** is stock options or RSUs, vesting monthly over a period (four years by default) after a cliff (one year by default), with nothing vesting before the cliff. Options have a strike price, usually the share price on the day they're granted, and lapse after ten years; HR records exercises, up to what has vested. Equity is valued at the latest share price (in US dollars): options at what the price is above their strike, RSUs at the price.

Who sees whose pay follows the same scope as everything else: yourself always, HR everyone, and a lead the people in their reporting line. The API filters salary changes and grants row by row, answers `404` for a record you can't see, and refuses anything else with `403` or, for bad input, `422` with the reason. The pay and vesting rules are in `src/app/shared/functions/pay.ts` and `equity.ts`.

### The sample data

Dates are relative to today, so the demo always looks current.

- **People:** 18 people in four departments and two reporting lines. Engineering reports to Olivia Bennett, as does Delivery, where Evelyn Kim manages Henry Silva. Design and Quality report to Sophia Lindqvist. Each person has a job title, department, role, level, location (London, Lisbon, Berlin or remote), start date, manager, work email, phone and personal email. Charlotte Dubois joined six weeks ago and is the newest, so her first-year leave allowance is a part of the full one.
- **Away today:** Noah Kowalski (vacation), Isabella Rossi (sick) and Benjamin Haddad (paternity leave). Only HR sees all three reasons; the Team Lead sees the ones in her reporting line, and the other accounts see that they are away.
- **Time off:** six requests are waiting for approval. Four are from Olivia's reporting line, including Charlotte's, and two from Sophia's. One is declined, and the rest are approved in the past or ahead.
- **Hiring:** eight jobs, two of them contract and one a draft. 11 candidates: three in CV screening, two being scheduled, two waiting on interview feedback, two at offer (Kenji Watanabe's, above the band, waits for HR; Ines Carvalho has a contract offer to answer), one onboarding and one rejected.
- **Contract staff:** Mason Tanaka, on a second contract that ends in 24 days.
- **Learning:** 8 courses, of which three are mandatory (welcome, security and respect at work). There are about 75 enrollments, three of them overdue (James O'Connor, Isabella Rossi and Charlotte Dubois).
- **Projects:** four projects and two sub-projects, with their teams.
- **Performance:** a closed mid-year check-in with all reviews acknowledged, and an open year-end review. Charlotte hasn't written her self review yet; Liam Chen, Noah Kowalski and Amelia García have, so theirs wait on Olivia. Lucas Moreau's and Henry Silva's are shared, and Ava Patel and Mia Okafor have acknowledged theirs. 11 people have goals, some at risk.
- **Onboarding:** Charlotte is six weeks in, with her mandatory training task overdue and her 90-day review ahead. Harper Nguyen's onboarding is finished. Elijah Schmidt leaves in just over two weeks, so Olivia's handover tasks are due this week.
- **Benefits:** seven plans and next year's open enrollment, open now. All permanent staff have last year's choices; Olivia covers her family, and Liam and Benjamin cover a partner or child. Four people have already chosen for next year. Charlotte hasn't chosen dental or vision.
- **Surveys:** a closed Q3 pulse (14 answers), an open Q4 pulse that Olivia and Charlotte haven't answered yet, and a draft for Engineering. Delivery is the least happy team.
- **Documents:** three company policies, two of them to acknowledge (the code of conduct is new, so most people still owe it). Everyone has an employment contract; Charlotte also has two payslips and a passport scan that expires in 24 days.
- **Pay:** all permanent staff have a hire salary and up to three yearly reviews on 1 April. Lucas Moreau and Mia Okafor (Lisbon) are paid below their bands and Benjamin Haddad above his. Two raises are waiting for HR: Olivia's for Liam Chen and Sophia's for Mia; Olivia's earlier one for Ethan Novak was declined.
- **Equity:** 14 grants. Most long-serving people have options at the share price of the day they joined, and some have exercised part of them. Charlotte has RSUs and Harper Nguyen options that haven't reached their cliff, and Olivia has an RSU refresher. The share price has risen from $0.85 to $9.40 over five valuations.

### Things to try

- **As the Team Lead,** approve Charlotte's request from Home. Then open a developer's profile and change their location: the private fields are locked. Open a designer's profile and there is nothing to edit or approve: they report to Sophia. Under People › Compensation, propose a raise for Noah Kowalski and watch the dialog show the raise and where it lands in his band.
- **As the Recruiter,** move a candidate through the board, then finish Nora Fitzgerald's pre-start checks and add them to People. The salary, onboarding checklist and mandatory courses follow by themselves.
- **As the HR Administrator,** approve Kenji's offer from Home, or return it with a reason. Then extend Mason Tanaka's contract under Hiring › Contract staff.
- **As the Recruiter,** record that Ines Carvalho accepted, and compare the contract checks and checklist with Nora's.
- **As the Learning Coordinator,** create a course and assign it to the overdue people.
- **As the Employee,** open People › Your pay to see Charlotte's salary and her RSUs waiting on their cliff. Book time off (it can only be for Charlotte) and watch the form count working days against what she has left; ask for more than that and it won't send. Withdraw the request, and log a module on her overdue security course.
- **As the Employee,** open People › Performance, save a draft of Charlotte's self review, then submit it. Sign in as the Team Lead and it is waiting on Home.
- **As the Recruiter,** start offboarding for Mason Tanaka from People › Onboarding, or add a new hire with a start date and watch their onboarding appear.
- **As the Team Lead,** tick off "Plan the handover" for Elijah from the Tasks tab on Home.
- **As the Team Lead,** write and share Liam's review from People › Performance, and update his goals on the same page.
- **As the Employee,** open People › Benefits and add dental for Charlotte and a partner: it asks for the partner's details first, then shows the cost from 1 January.
- **As the HR Administrator,** open Olivia's benefits and open a life-event window for her.
- **As the Employee,** answer the Q4 pulse from Home, then open the closed Q3 pulse to see the company's scores.
- **As the HR Administrator,** open the Q4 pulse to see results so far, or edit and open the Engineering draft.
- **As the Employee,** open People › Documents: acknowledge the code of conduct, download a payslip, and upload a certificate. Try renaming a web page to `.pdf` and uploading it.
- **As the HR Administrator,** open People › Audit log after trying the steps above: every approval, edit and refusal is there, with what changed. Try a wrong password first and it shows as a failed sign-in.
- **As anyone,** open People › Org chart and search for "release": the chart narrows to Henry Silva and the two managers above him.
- **As the HR Administrator,** approve Olivia's raise for Liam from Home, filter Compensation to people below their band, grant Henry Silva options, record an exercise for Liam, or edit a pay band. Filter People by department, change someone's phone number, or remove a person.

Changes are saved to `localStorage`, so they survive a reload. With the app open in two tabs, each picks up the other's changes the next time it loads or saves something. **Reset demo data**, at the foot of every page, restores the original data. Data saved by an older version is upgraded in place, keeping your changes.

### Using a real API

To point the app at a real API instead, set `demo: false` and `apiUrl` in `src/environments/environment*.ts`. If the API is on another origin, add that origin to `connect-src` in the Content-Security-Policy in `src/index.html`; without it the browser blocks every request. For a local API that is `connect-src 'self' http://localhost:3000`.

The mock API follows the same json-server style routes the services already call (`/employees`, `/employees/:id`, `?firstName_like=`), plus these:

- `POST /api/auth/login`, `POST /api/auth/logout` and `POST /api/auth/register`.
- `GET /api/auth/session`, which returns the signed-in user and their current permissions. The app calls it at startup, so a role change takes effect without signing out, and an expired session sends you back to sign in.
- `/employees`. A record that makes no sense gets a `422` saying why: a missing name, an unknown role or department, or a manager who isn't in People or already reports to them. When someone is removed, their reports move up to that person's manager, and their id is never used again.
- `/projects`, readable by everyone signed in; only HR (`EditEmployeeGeneralDetails` with `OrgWideAccess`) creates, changes or removes them.
- `/jobs`, `/candidates` and `/offers`, for `ManageHiring`. An offer moves with `PATCH /offers/:id` and `{ action, reason? }`, where `action` is `submit`, `approve`, `return`, `send`, `accept`, `decline` or `withdraw`; its terms change only while it's a draft. `PATCH /candidates/:id` with `{ checks: { [name]: boolean } }` ticks pre-start checks, and `POST /candidates/:id/hire` adds them to People.
- `/contracts`, filterable by `employeeId`, without the rate for callers who may not see that person's pay. `POST /contracts` with `{ employeeId, endDate, rate, rateUnit }` extends one (`ManageCompensation`).
- `/courses` and `/enrollments` for learning, filterable by `courseId` and `employeeId`. The API derives each enrollment's `status` and `progress` from `completedModules`, returns enrollments only for the caller and the people they assign training to, and gives each course an `enrolledCount` and `completedCount` for everyone.
- `/benefit-plans` and `/enrollment-windows` (everyone reads; `ManageBenefits` writes), and `/benefit-elections` and `/special-enrollments`, returned only to the person and HR. A choice is `POST /benefit-elections`; the API sets its start date and reason from whichever window is open.
- `/surveys` (drafts for `ManageSurveys` only), `POST /surveys/:id/responses` with `{ answers }`, and `GET /surveys/:id/results`, which returns totals only.
- `/documents`, returning company policies to everyone and personal documents to the person and HR, without file contents. `GET /documents/:id/content` returns the file. `PATCH /documents/:id` with `{ acknowledge: true }` is the only change people make to a document.
- `GET /audit-log?q=&entity=&action=&employeeId=&from=&to=&limit=&offset=`, newest first, returns `{ total, entries }` to `ViewAuditLog` only. It has no route that writes.
- `/journeys` and `/journey-tasks`, returned only for the caller, the people below them, or everyone for `ManageJourneys`. `POST /journeys` creates the checklist; a task is ticked with `PATCH /journey-tasks/:id` and `{ done }`, which only its owner may do.
- `/goals`, `/review-cycles` and `/reviews`. Goals and reviews come back only for the caller and the people they review, with drafts and unshared manager reviews left out. A review changes one step at a time through `PATCH /reviews/:id` with `{ self, submit }`, `{ manager, submit }` or `{ acknowledge: true }`; starting a cycle (`POST /review-cycles`) creates everyone's reviews.
- `/salary-changes` and `/stock-grants`, filterable by `employeeId`, return only the records the caller may see. `/pay-bands` and `/share-prices` are readable by everyone signed in.
- `GET /leave-balances?employeeId=&year=`, which returns the allowance, days taken, days pending and days remaining per leave type. Without `employeeId` it returns everyone the caller may see: themselves, plus the people they approve time off for. `year` defaults to the current year.

A record keeps only the fields its type has (`src/app/demo/stored-fields.ts`); anything else in a request is dropped. Courses, projects, enrollments, enrollment windows and benefit plans are checked whenever they are saved, and one that makes no sense gets a `4xx` saying why.

Every data request needs a bearer token from login. `POST /api/auth/logout` ends that token's session, and a wrong password for the same address five times in a row gets a `429` for the next five minutes.

## Development server

Run `npm start` (or `npx ng serve`) for a dev server. Navigate to `http://localhost:4200/`. The application will automatically reload if you change any of the source files.

## Code scaffolding

Run `npx ng generate component component-name` to generate a new component. You can also use `npx ng generate directive|pipe|service|class|guard|interface|enum|module`.

## Build

Run `npm run build` (or `npx ng build`) to build the project. The build artifacts will be stored in the `dist/hrms/` directory.

`src/index.html` carries the app's Content-Security-Policy: scripts, styles, fonts and requests from its own origin only, and Trusted Types, so a string can never be written to the page as HTML outside Angular's own templates. A few protections only work as response headers, so send these from whatever serves the build:

```
Content-Security-Policy: frame-ancestors 'none'
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Strict-Transport-Security: max-age=31536000
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

The first two stop other sites showing the app in a frame. Send `Strict-Transport-Security` only once the site is served over HTTPS.

## Running unit tests

Run `npm test` to execute the unit tests via [Karma](https://karma-runner.github.io). For a single headless run, as in CI, use `npm test -- --watch=false --browsers=ChromeHeadless`.

## Running end-to-end tests

Run `npx ng e2e` to execute the end-to-end tests via a platform of your choice. To use this command, you need to first add a package that implements end-to-end testing capabilities.

## Further help

To get more help on the Angular CLI use `npx ng help` or go check out the [Angular CLI Overview and Command Reference](https://angular.dev/cli) page.
