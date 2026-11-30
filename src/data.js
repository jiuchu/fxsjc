import { json2satrec, propagate } from 'satellite.js';

const cache = new Map();
const dataBase = `${import.meta.env.BASE_URL}data/`;
const AU_KM = 149597870.7;

export async function loadJSON(name) {
  if (cache.has(name)) return cache.get(name);
  const suffix = import.meta.env.DEV ? `?t=${Date.now()}` : '';
  const response = await fetch(`${dataBase}${name}${suffix}`, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${name} 读取失败（HTTP ${response.status}）`);
  const value = await response.json();
  cache.set(name, value);
  return value;
}

export function formatUTC(value, withSeconds = false) {
  const timestamp = typeof value === 'number' ? value * 1000 : Date.parse(value);
  if (!Number.isFinite(timestamp)) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'UTC', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}), hour12: false,
  }).format(new Date(timestamp)).replaceAll('/', '-');
}

export function formatBeijing(value, withSeconds = false) {
  const timestamp = typeof value === 'number' ? value * 1000 : Date.parse(value);
  if (!Number.isFinite(timestamp)) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}), hour12: false,
  }).format(new Date(timestamp)).replaceAll('/', '-');
}

export function formatClock(value) {
  if (!Number.isFinite(Date.parse(value))) return '--:--:--';
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(value));
}

export function formatDistanceKm(value) {
  if (!Number.isFinite(value)) return '—';
  if (value >= 1e9) return `${(value / 1e9).toFixed(value >= 1e10 ? 1 : 2)} 十亿 km`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(value >= 1e8 ? 1 : 2)} 百万 km`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)} 千 km`;
  return `${value.toFixed(0)} km`;
}

export function formatAu(value) {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(value < 1 ? 4 : 2)} AU`;
}

export function formatLightTime(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(2)} 小时`;
  if (seconds >= 60) return `${(seconds / 60).toFixed(1)} 分钟`;
  return `${seconds.toFixed(1)} 秒`;
}

export function provenanceLabel(value) {
  return ({
    definitive: '确定星历',
    predictive: '预测星历',
    'last prediction': '最后预测轨道',
    TLE: 'TLE 轨道推算',
    'science archive': '科学档案星历',
    'communication link': '通信链路状态',
    'space weather': '空间天气测量',
  })[value] ?? value;
}

export function sourceURL(id) {
  return ({
    SSC: 'https://sscweb.gsfc.nasa.gov/',
    HAPI: 'https://cdaweb.gsfc.nasa.gov/hapi/',
    'NASA JPL Horizons': 'https://ssd.jpl.nasa.gov/horizons/',
    CelesTrak: 'https://celestrak.org/',
    DSN: 'https://eyes.nasa.gov/dsn/',
    SWPC: 'https://www.swpc.noaa.gov/',
    LL2: 'https://thespacedevs.com/llapi',
  })[id] ?? 'https://www.nasa.gov/';
}

export function escapeHTML(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

export function pointAt(trajectory, time) {
  if (!trajectory?.length) return null;
  const target = Date.parse(time);
  if (target <= Date.now()) {
    let latest = null;
    for (const point of trajectory) {
      if (Date.parse(point.sample_time) <= target) latest = point;
      else break;
    }
    return latest ?? trajectory[0];
  }
  let nearest = trajectory[0];
  let distance = Math.abs(Date.parse(nearest.sample_time) - target);
  for (const point of trajectory) {
    const current = Math.abs(Date.parse(point.sample_time) - target);
    if (current < distance) {
      nearest = point;
      distance = current;
    }
  }
  return nearest;
}

export function trajectoryRange(target) {
  if (!target || target.category === 'earth-gp' || !target.trajectory?.length) return null;
  const start = Date.parse(target.trajectory[0].sample_time);
  const end = Date.parse(target.trajectory.at(-1).sample_time);
  return Number.isFinite(start) && Number.isFinite(end) ? { start, end } : null;
}

export function timeInRange(range, time) {
  if (!range) return true;
  const timestamp = Date.parse(time);
  return Number.isFinite(timestamp) && timestamp >= range.start && timestamp <= range.end;
}

export function catalogMission(item) {
  return {
    id: item.id,
    name: item.name,
    code: item.name,
    agency: 'NASA SSC 目录',
    category: item.id === 'iss' ? 'earth' : 'catalog',
    source: 'SSC',
    dataset: item.id,
    ssc: item.id,
    color: '#7f9fb0',
    description: '来自 NASA SSC 公开目录；选择后按需读取星历。',
    catalog: item,
    position: null,
    trajectory: [],
  };
}

function typedValue(value) {
  return Array.isArray(value) && value.length > 1 ? value[1] : value;
}

function objectList(value) {
  const inner = typedValue(value);
  return (Array.isArray(inner) ? inner : inner == null ? [] : [inner]).map(typedValue);
}

export function parseSSCPayload(payload) {
  const result = payload?.[1]?.Result?.[1];
  if (!result || result.StatusCode !== 'SUCCESS') throw new Error(result?.StatusCode ?? 'SSC 未返回成功状态');
  return objectList(result.Data).flatMap((record) => {
    if (!record?.Id || !record.Coordinates) return [];
    const coordinate = objectList(record.Coordinates)[0];
    const times = objectList(record.Time).filter((value) => typeof value === 'string');
    if (!coordinate) return [];
    const xs = objectList(coordinate.X).map(Number);
    const ys = objectList(coordinate.Y).map(Number);
    const zs = objectList(coordinate.Z).map(Number);
    const radial = objectList(record.RadialLength).map(Number);
    return xs.flatMap((x, index) => {
      if (!times[index] || ![x, ys[index], zs[index]].every(Number.isFinite)) return [];
      return [{
        sample_time: new Date(times[index]).toISOString(),
        position_km: [x, ys[index], zs[index]],
        position_au: [x / AU_KM, ys[index] / AU_KM, zs[index] / AU_KM],
        radius_km: radial[index],
        coordinate_frame: coordinate.CoordinateSystem ?? 'GSE',
        units: 'km',
        provenance: new Date(times[index]).getTime() > Date.now() ? 'predictive' : 'definitive',
      }];
    });
  }).sort((a, b) => Date.parse(a.sample_time) - Date.parse(b.sample_time));
}

export async function fetchLiveSSC(id, center = new Date(), halfWindowMinutes = 30) {
  const format = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const start = format(new Date(center.getTime() - halfWindowMinutes * 60000));
  const end = format(new Date(center.getTime() + halfWindowMinutes * 60000));
  const url = `https://sscweb.gsfc.nasa.gov/WS/sscr/2/locations/${encodeURIComponent(id.toLowerCase())}/${start},${end}/gse/?resolutionFactor=1`;
  const response = await fetch(url, { headers: { Accept: 'application/json', Origin: location.origin }, signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(`SSC HTTP ${response.status}`);
  return parseSSCPayload(await response.json());
}

export function parseHapiCSV(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('#'));
  if (!lines.length) return [];
  const first = lines[0].split(',').map((item) => item.trim());
  const headers = first[0].toLowerCase() === 'time' ? first : ['Time', 'RAD_AU', 'SE_LAT', 'SE_LON', 'HG_LAT', 'HG_LON', 'HGI_LAT', 'HGI_LON'];
  return lines.slice(first[0].toLowerCase() === 'time' ? 1 : 0).flatMap((line) => {
    const values = line.split(',');
    const row = Object.fromEntries(headers.map((header, index) => [header, values[index]?.trim() ?? '']));
    const radius = Number(row.RAD_AU);
    const latitude = Number(row.HGI_LAT);
    const longitude = Number(row.HGI_LON);
    if (!row.Time || ![radius, latitude, longitude].every(Number.isFinite)) return [];
    const lat = latitude * Math.PI / 180;
    const lon = longitude * Math.PI / 180;
    const planar = radius * Math.cos(lat);
    return [{
      sample_time: new Date(row.Time).toISOString(),
      position_au: [planar * Math.cos(lon), planar * Math.sin(lon), radius * Math.sin(lat)],
      radius_au: radius,
      latitude_hgi: latitude,
      longitude_hgi: longitude,
      coordinate_frame: 'HGI',
      units: 'AU, degree',
      provenance: Date.parse(row.Time) > Date.now() ? 'predictive' : 'science archive',
    }];
  }).sort((a, b) => Date.parse(a.sample_time) - Date.parse(b.sample_time));
}

export async function fetchLiveHapi(dataset) {
  const start = new Date(Date.now() - 24 * 3600000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const end = new Date(Date.now() + 24 * 3600000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const params = new URLSearchParams({ id: dataset, 'time.min': start, 'time.max': end, format: 'csv' });
  const response = await fetch(`https://cdaweb.gsfc.nasa.gov/hapi/data?${params}`, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`HAPI HTTP ${response.status}`);
  const text = await response.text();
  if (/1201|No data/i.test(text.slice(0, 500))) return [];
  return parseHapiCSV(text);
}

const earthNames = {
  'ISS (ZARYA)': '国际空间站',
  'CSS (TIANHE)': '中国空间站',
  'CSS (WENTIAN)': '问天实验舱',
  'CSS (MENGTIAN)': '梦天实验舱',
  'HUBBLE SPACE TELESCOPE': '哈勃空间望远镜',
};

export function displayEarthName(name) {
  return earthNames[name] ?? name;
}

export function earthState(object, date) {
  const satrec = json2satrec(object);
  const pv = propagate(satrec, date);
  if (!pv?.position || typeof pv.position.x !== 'number') return null;
  return {
    position_km: [pv.position.x, pv.position.y, pv.position.z],
    velocity_km_s: [pv.velocity.x, pv.velocity.y, pv.velocity.z],
    sample_time: date.toISOString(),
    coordinate_frame: 'TEME',
    units: 'km, km/s',
    provenance: 'TLE',
  };
}

export function displayMission(mission) {
  if (mission.category === 'catalog') return mission;
  return mission;
}
