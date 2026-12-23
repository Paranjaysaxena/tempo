# Tempo

Tasks, projects and focus sessions in one place. Every pomodoro belongs to a task and every task can belong to a project, so you can see where your time goes.

Your data lives in **your own Google Sheet**. Every person gets their own copy, built from `sheet-template.json`. No sheet id is in the code.

It runs in two places from the same files, with no build step:

- **Inside Claude**, as an artifact, using your Google Sheets and Google Drive connectors.
- **On a normal website**, where anyone signs in with Google.

The timer is plain browser code. It never calls Claude and uses no tokens.

| File | What it holds |
| --- | --- |
| `index.html` | Page structure and styles |
| `app.js` | Screens, task editing and the focus timer |
| `parse.js` | Reads quick-add lines and handles dates |
| `rewards.js` | Beats, levels, streaks, challenges and badges |
| `store.js` | The only file that reads and writes the Google Sheet |
| `sheet-template.json` | The template each sheet is made from. Rebuild it with `node tools/make-template.js` |
| `site-config.json` | Google sign-in id for a public website |

## Quick add

`Fix login tomorrow 5pm #Website !high ~3 @bug`

| Type | To set |
| --- | --- |
| `today`, `tomorrow`, `friday`, `25 dec`, `25/12`, `in 2 weeks` | Due date |
| `5pm`, `17:00` | Time |
| `#Website` | Project. A new name makes a new project |
| `!high`, `!med`, `!low` | Priority |
| `~3` | Planned focus sessions |
| `@bug` | Tag |
| `every day`, `weekdays`, `every monday`, `monthly` | Repeats |

## The sheet

| Tab | What it holds |
| --- | --- |
| Summary | Open, due and overdue counts, and the last 14 days |
| Projects | One row per project, with open tasks, done tasks and focus minutes worked out |
| Tasks | One row per task |
| Focus log | One row per focus session |
| Milestones | Dates to reach in each project |
| Rewards | Your rewards and prices, what you've claimed, bonuses and badges |
| Settings | Timer lengths, daily goal and sounds |

You can edit any of it by hand, or add a task row with just a name. Tempo fills in the rest. Leave the grey columns alone.

## Rewards

| Action | Beats |
| --- | --- |
| Each focused minute | 1 |
| Finish a task | 5, or 10 if high priority |
| Finish it by its due date | 5 more |
| Reach the daily focus goal | 30 |
| Reach a milestone | 50 |
| Finish the weekly challenge | 100 |

Spend beats on rewards you set yourself. Levels go by everything ever earned, so spending never lowers them. One missed day a week is a rest day and doesn't break a streak. Streaks are counted from the last 130 days of sessions.

Sheets made before rewards existed are upgraded the next time they are opened. The upgrade only adds a tab and a setting.

## Plan

1. **Done:** sheet sync, tasks, projects, milestones, repeats, Today, the focus timer and rewards
2. Board and timeline views, and "blocked by"
3. Insights and AI planning

## Put it on a public website

1. In Google Cloud, create a project and turn on the **Google Sheets API** and **Google Drive API**.
2. Set up the OAuth consent screen with the scope `drive.file`. It only lets Tempo open files it made.
3. Create an **OAuth client id** of type Web application, and add your site's address as an authorised JavaScript origin.
4. Put that id in `site-config.json`. A client id is public by design. Never add a client secret.
5. Host the files, for example with GitHub Pages.
