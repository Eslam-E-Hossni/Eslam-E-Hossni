// Builds dist/streak.svg (total contributions, current streak, longest streak)
// from GitHub's own contribution calendar. No dependencies; needs Node 18+.
// Usage: GITHUB_TOKEN=... node streak-card.mjs <login> <output.svg>
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

const [login, outPath = "dist/streak.svg"] = process.argv.slice(2);
if (!login) throw new Error("usage: streak-card.mjs <login> <output.svg>");

async function gql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      authorization: `bearer ${process.env.GITHUB_TOKEN}`,
      "content-type": "application/json",
      "user-agent": "profile-streak-card",
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) {
    throw new Error(`GraphQL failed: ${res.status} ${JSON.stringify(json.errors ?? json)}`);
  }
  return json.data;
}

async function fetchDays() {
  const { user } = await gql(`query($login:String!){user(login:$login){createdAt}}`, { login });
  if (!user) throw new Error(`user ${login} not found`);
  const now = new Date();
  const days = [];
  for (let year = new Date(user.createdAt).getUTCFullYear(); year <= now.getUTCFullYear(); year++) {
    const from = `${year}-01-01T00:00:00Z`;
    const to = year === now.getUTCFullYear() ? now.toISOString() : `${year}-12-31T23:59:59Z`;
    const data = await gql(
      `query($login:String!,$from:DateTime!,$to:DateTime!){user(login:$login){
        contributionsCollection(from:$from,to:$to){contributionCalendar{
          weeks{contributionDays{date contributionCount}}}}}}`,
      { login, from, to },
    );
    for (const week of data.user.contributionsCollection.contributionCalendar.weeks) {
      for (const day of week.contributionDays) days.push({ date: day.date, count: day.contributionCount });
    }
  }
  return days;
}

export function computeStats(daysIn, todayIso) {
  const seen = new Set();
  const days = [];
  for (const d of [...daysIn].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    if (d.date > todayIso || seen.has(d.date)) continue;
    seen.add(d.date);
    days.push(d);
  }
  let total = 0, first = null;
  let longest = { length: 0, start: null, end: null };
  let run = { length: 0, start: null, end: null };
  for (const d of days) {
    total += d.count;
    if (d.count > 0) {
      if (!first) first = d.date;
      run = run.length === 0 ? { length: 1, start: d.date, end: d.date } : { length: run.length + 1, start: run.start, end: d.date };
      if (run.length > longest.length) longest = { ...run };
    } else {
      run = { length: 0, start: null, end: null };
    }
  }
  // Current streak: the run ending today, or ending yesterday if today is still empty.
  let current = { length: 0, start: null, end: null };
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  for (; i >= 0 && days[i].count > 0; i--) {
    current = { length: current.length + 1, start: days[i].date, end: current.end ?? days[i].date };
  }
  return { total, first, current, longest };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmt(iso, withYear) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}${withYear ? `, ${y}` : ""}`;
}
function range(streak, thisYear) {
  if (!streak.start) return "—";
  const withYear = !(streak.start.startsWith(thisYear) && streak.end.startsWith(thisYear));
  return streak.start === streak.end ? fmt(streak.start, withYear) : `${fmt(streak.start, withYear)} - ${fmt(streak.end, withYear)}`;
}
const num = (n) => n.toLocaleString("en-US");

export function render(stats, todayIso) {
  const year = todayIso.slice(0, 4);
  const c = { bg: "#141321", accent: "#fe428e", text: "#a9fef7", ring: "#fe428e", fire: "#f8d847", line: "#a9fef755" };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="495" height="195" viewBox="0 0 495 195" role="img" aria-label="GitHub streak: ${num(stats.total)} total contributions, current streak ${stats.current.length}, longest streak ${stats.longest.length}">
<style>
text{font-family:"Segoe UI",Ubuntu,"Helvetica Neue",Arial,sans-serif;text-anchor:middle}
.n{font-size:28px;font-weight:700}.l{font-size:14px}.d{font-size:12px}
@keyframes f{from{opacity:0}to{opacity:1}}g.c{animation:f .6s ease-in forwards}
</style>
<rect width="495" height="195" rx="4.5" fill="${c.bg}"/>
<line x1="165" y1="28" x2="165" y2="170" stroke="${c.line}"/><line x1="330" y1="28" x2="330" y2="170" stroke="${c.line}"/>
<g class="c">
<text x="82.5" y="80" class="n" fill="${c.accent}">${num(stats.total)}</text>
<text x="82.5" y="116" class="l" fill="${c.accent}">Total Contributions</text>
<text x="82.5" y="146" class="d" fill="${c.text}">${stats.first ? `${fmt(stats.first, true)} - Present` : "—"}</text>
<circle cx="247.5" cy="71" r="40" fill="none" stroke="${c.ring}" stroke-width="5"/>
<rect x="232.5" y="19" width="30" height="24" fill="${c.bg}"/>
<path transform="translate(238.5 18)" fill="${c.fire}" d="M9 0c1.5 3.5-1 5.5-2.500 7.500C5 9.500 4 11.500 4 13.500 4 17.100 6.500 20 9 20s5-2.900 5-6.500c0-1.200-.300-2.300-.800-3.300-.600 1.300-1.400 2-2.400 2.300.900-2.700.700-6.900-1.800-12.500z"/>
<text x="247.5" y="81" class="n" fill="${c.fire}">${num(stats.current.length)}</text>
<text x="247.5" y="140" class="l" fill="${c.fire}" font-weight="700">Current Streak</text>
<text x="247.5" y="162" class="d" fill="${c.text}">${range(stats.current, year)}</text>
<text x="412.5" y="80" class="n" fill="${c.accent}">${num(stats.longest.length)}</text>
<text x="412.5" y="116" class="l" fill="${c.accent}">Longest Streak</text>
<text x="412.5" y="146" class="d" fill="${c.text}">${range(stats.longest, year)}</text>
</g>
</svg>
`;
}

const todayIso = new Date().toISOString().slice(0, 10);
const days = process.env.STREAK_MOCK ? JSON.parse(readFileSync(process.env.STREAK_MOCK, "utf8")) : await fetchDays();
const stats = computeStats(days, todayIso);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, render(stats, todayIso));
console.log(`streak card written to ${outPath}:`, JSON.stringify(stats));
