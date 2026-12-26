// Draws the README cards (stats, top languages, contribution graph) as SVG files.
// Runs in GitHub Actions with the built-in GITHUB_TOKEN. No packages needed.
import { mkdir, readFile, writeFile } from "node:fs/promises";

const LOGIN = process.env.GITHUB_USER || "Binoy2003";
const OUT = process.env.OUT_DIR || "dist";
const FONT = "font-family=\"'Segoe UI', Ubuntu, Helvetica, Arial, sans-serif\"";
const C = { bg: "#1a1b27", title: "#70a5fd", text: "#a9b1d6", value: "#bf91f3", line: "#38bdae", grid: "#2a2e42" };

const QUERY = `query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      totalCommitContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
  }
}`;

async function loadUser() {
  if (process.env.FIXTURE) return JSON.parse(await readFile(process.env.FIXTURE, "utf8"));
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${process.env.GITHUB_TOKEN}`, "Content-Type": "application/json", "User-Agent": LOGIN },
    body: JSON.stringify({ query: QUERY, variables: { login: LOGIN } }),
  });
  const body = await res.json();
  // Fail the run instead of publishing empty cards; the previous cards stay online.
  if (!res.ok || body.errors || !body.data?.user) throw new Error(`GitHub API: ${res.status} ${JSON.stringify(body.errors ?? body)}`);
  return body.data.user;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const card = (w, h, title, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}" ${FONT}>
<rect width="${w}" height="${h}" rx="6" fill="${C.bg}"/>
<text x="25" y="35" font-size="18" font-weight="600" fill="${C.title}">${esc(title)}</text>
${body}
</svg>
`;

function statsCard(u) {
  const c = u.contributionsCollection;
  const rows = [
    ["Contributions (last year)", c.contributionCalendar.totalContributions],
    ["Commits (last year)", c.totalCommitContributions],
    ["Pull requests", u.pullRequests.totalCount],
    ["Issues", u.issues.totalCount],
    ["Stars earned", u.repositories.nodes.reduce((n, r) => n + r.stargazerCount, 0)],
    ["Followers", u.followers.totalCount],
  ];
  return card(420, 200, "GitHub Stats", rows.map(([k, v], i) => {
    const y = 64 + i * 23;
    return `<text x="25" y="${y}" font-size="14" fill="${C.text}">${k}</text><text x="395" y="${y}" font-size="14" font-weight="700" text-anchor="end" fill="${C.value}">${v.toLocaleString("en-US")}</text>`;
  }).join("\n"));
}

function langsCard(u) {
  const sizes = new Map();
  for (const repo of u.repositories.nodes)
    for (const { size, node } of repo.languages.edges) {
      const l = sizes.get(node.name) ?? { name: node.name, color: node.color || "#858585", size: 0 };
      l.size += size;
      sizes.set(node.name, l);
    }
  const top = [...sizes.values()].sort((a, b) => b.size - a.size).slice(0, 8);
  const total = top.reduce((n, l) => n + l.size, 0) || 1;
  let x = 25;
  const bar = top.map((l) => {
    const w = (l.size / total) * 370;
    const r = `<rect x="${x.toFixed(2)}" y="54" width="${w.toFixed(2)}" height="10" fill="${esc(l.color)}"/>`;
    x += w;
    return r;
  }).join("");
  const legend = top.map((l, i) => {
    const lx = 25 + (i % 2) * 195, ly = 92 + Math.floor(i / 2) * 27;
    return `<circle cx="${lx + 5}" cy="${ly - 5}" r="5" fill="${esc(l.color)}"/><text x="${lx + 17}" y="${ly}" font-size="13" fill="${C.text}">${esc(l.name)} ${((l.size / total) * 100).toFixed(1)}%</text>`;
  }).join("\n");
  return card(420, 200, "Most Used Languages", `<clipPath id="b"><rect x="25" y="54" width="370" height="10" rx="5"/></clipPath><g clip-path="url(#b)">${bar}</g>\n${legend}`);
}

function graphCard(u) {
  const days = u.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays).slice(-31);
  const W = 850, H = 300, L = 50, R = 825, T = 60, B = 250;
  const step = Math.max(1, Math.ceil(Math.max(...days.map((d) => d.contributionCount)) / 4));
  const max = step * 4;
  const px = (i) => L + (i * (R - L)) / (days.length - 1);
  const py = (n) => B - (n / max) * (B - T);
  const grid = [0, 1, 2, 3, 4].map((k) => `<line x1="${L}" x2="${R}" y1="${py(k * step)}" y2="${py(k * step)}" stroke="${C.grid}"/><text x="${L - 10}" y="${py(k * step) + 4}" font-size="12" text-anchor="end" fill="${C.text}">${k * step}</text>`).join("\n");
  const pts = days.map((d, i) => `${px(i).toFixed(1)},${py(d.contributionCount).toFixed(1)}`);
  const fmt = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const labels = days.map((d, i) => (i % 5 ? "" : `<text x="${px(i)}" y="${B + 24}" font-size="12" text-anchor="middle" fill="${C.text}">${fmt(d.date)}</text>`)).join("");
  const dots = days.map((d, i) => `<circle cx="${px(i).toFixed(1)}" cy="${py(d.contributionCount).toFixed(1)}" r="3.5" fill="${C.value}"/>`).join("");
  return card(W, H, "Contributions, last 31 days", `${grid}
<polygon points="${L},${B} ${pts.join(" ")} ${R},${B}" fill="${C.line}" opacity="0.15"/>
<polyline points="${pts.join(" ")}" fill="none" stroke="${C.line}" stroke-width="2.5" stroke-linejoin="round"/>
${dots}${labels}`);
}

const user = await loadUser();
await mkdir(OUT, { recursive: true });
await writeFile(`${OUT}/stats.svg`, statsCard(user));
await writeFile(`${OUT}/top-langs.svg`, langsCard(user));
await writeFile(`${OUT}/activity-graph.svg`, graphCard(user));
console.log(`Cards written to ${OUT}/`);
