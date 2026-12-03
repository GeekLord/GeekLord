// Keeps the "Tribal Rhythms" section of README.md current.
// Public RSS only (no key). Optional channel stats if YOUTUBE_API_KEY is set.
// Only the text between the TRIBAL-RHYTHMS markers is ever rewritten.
import fs from 'node:fs';

const CHANNEL_ID = 'UCmjnYnaNl1YO8zuKYUBzQ-Q';
const CHANNEL_URL = 'https://www.youtube.com/@Tribal_Rhythms';
const FEED_URL = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`;
const README = 'README.md';
const START = '<!-- TRIBAL-RHYTHMS:START -->';
const END = '<!-- TRIBAL-RHYTHMS:END -->';
const MAX_VIDEOS = 5;
const FORCE = process.env.FORCE_UPDATE === 'true';

const istDate = (d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const prettyDate = (iso) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
const compact = (n) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

async function getWithRetry(url, { attempts = 4, json = false } = {}) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'GeekLord-profile-updater/1.0' }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return json ? await res.json() : await res.text();
    } catch (err) {
      lastErr = err;
      if (i < attempts) await new Promise((r) => setTimeout(r, 2000 * 2 ** (i - 1)));
    }
  }
  // Never echo the URL: it may carry an API key.
  throw new Error(`request failed after ${attempts} attempts: ${lastErr.message}`);
}

function parseFeed(xml) {
  if (!xml.includes(`<yt:channelId>${CHANNEL_ID.slice(2)}</yt:channelId>`)) throw new Error('feed is not for the expected channel');
  const videos = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const b = m[1];
    const id = b.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    const title = decode(b.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '');
    const url = decode(b.match(/<link rel="alternate" href="([^"]+)"/)?.[1] ?? '');
    const published = b.match(/<published>([^<]+)<\/published>/)?.[1];
    const views = Number(b.match(/<media:statistics views="(\d+)"/)?.[1] ?? NaN);
    if (!id || !title || !/^https:\/\/www\.youtube\.com\//.test(url) || !published || Number.isNaN(Date.parse(published))) {
      throw new Error(`malformed feed entry: ${id ?? 'no id'}`);
    }
    videos.push({ id, title, url, published, views, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` });
  }
  if (videos.length === 0) throw new Error('feed has no entries');
  return videos;
}

async function channelStats() {
  const key = (process.env.YOUTUBE_API_KEY || '').trim();
  if (!key) return null;
  try {
    const j = await getWithRetry(`https://www.googleapis.com/youtube/v3/channels?part=statistics&id=${CHANNEL_ID}&key=${encodeURIComponent(key)}`, { json: true });
    const s = j.items?.[0]?.statistics;
    if (!s) throw new Error('no statistics in response');
    return { subs: s.hiddenSubscriberCount ? null : Number(s.subscriberCount), views: Number(s.viewCount), videos: Number(s.videoCount) };
  } catch (err) {
    console.warn(`Optional channel stats skipped: ${err.message}`);
    return null;
  }
}

function render(videos, stats, today) {
  const shown = videos.slice(0, MAX_VIDEOS);
  const feedViews = videos.reduce((a, v) => a + (Number.isFinite(v.views) ? v.views : 0), 0);
  const line = stats
    ? [stats.subs != null ? `${compact(stats.subs)} subscribers` : null, `${compact(stats.views)} views`, `${stats.videos} videos`].filter(Boolean).join(' · ')
    : `${videos.length} latest uploads · ${compact(feedViews)} views across them`;
  const cells = shown.map((v) => `    <td align="center" width="${Math.floor(100 / shown.length)}%" valign="top">
      <a href="${esc(v.url)}"><img src="${v.thumb}" alt="${esc(v.title)}" width="100%"></a><br>
      <sub><a href="${esc(v.url)}"><b>${esc(v.title)}</b></a></sub><br>
      <sub>${prettyDate(v.published)}${Number.isFinite(v.views) ? ` · ${compact(v.views)} views` : ''}</sub>
    </td>`).join('\n');
  return `${START}
<!-- tr-updated: ${today} -->
<div align="center">
<h2>Tribal Rhythms, latest on YouTube</h2>
<p><sub><a href="${CHANNEL_URL}">@Tribal_Rhythms</a> · ${line} · last updated ${today} (IST)</sub></p>
<table>
  <tr>
${cells}
  </tr>
</table>
</div>
${END}`;
}

async function main() {
  const today = istDate();
  const readme = fs.readFileSync(README, 'utf8');
  const s = readme.indexOf(START), e = readme.indexOf(END);
  if (s === -1 || e === -1 || e < s) throw new Error(`README.md is missing the ${START} / ${END} markers`);
  const current = readme.slice(s, e + END.length);
  if (!FORCE && current.includes(`<!-- tr-updated: ${today} -->`)) {
    console.log(`Section already updated for ${today} (IST). Skipping.`);
    return;
  }
  const videos = parseFeed(await getWithRetry(FEED_URL));
  const stats = await channelStats();
  const next = render(videos, stats, today);
  fs.writeFileSync(README, readme.slice(0, s) + next + readme.slice(e + END.length), 'utf8');
  console.log(`Updated Tribal Rhythms section for ${today}: ${videos.length} videos in feed, showing ${Math.min(MAX_VIDEOS, videos.length)}${stats ? ', with API stats' : ''}.`);
}

main().catch((err) => { console.error(`FAILED: ${err.message}`); process.exit(1); });
