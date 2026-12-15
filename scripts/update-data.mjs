import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = resolve(root, 'public/data');
const generatedAt = new Date().toISOString();
const statuses = {};

const missions = [
  { id: 'voyager1', name: '旅行者 1 号', code: 'VOYAGER 1', agency: 'NASA / JPL', dataset: 'VOYAGER1_HELIO1HR_POSITION', hzDes: '-31', ssc: 'voyager1', color: '#77e4f4', description: '飞越木星与土星后进入日球层顶外，是距离地球最远的人造航天器之一。' },
  { id: 'voyager2', name: '旅行者 2 号', code: 'VOYAGER 2', agency: 'NASA / JPL', dataset: 'VOYAGER2_HELIO1HR_POSITION', hzDes: '-32', ssc: 'voyager2', color: '#b5a2ff', description: '唯一近距离飞越天王星与海王星的探测器，沿不同方向离开日球层。' },
  { id: 'newhorizons', name: '新视野号', code: 'NEW HORIZONS', agency: 'NASA / APL', dataset: 'NEW_HORIZONS_HELIO1HR_POSITION', hzDes: '-98', ssc: 'newhorizons', color: '#ffc46b', description: '完成冥王星飞越后继续进入柯伊伯带，当前仍在返回日心位置档案。' },
  { id: 'psp', name: '帕克太阳探测器', code: 'PARKER SOLAR PROBE', agency: 'NASA / APL', dataset: 'PSP_HELIO1HR_POSITION', hzDes: '-96', ssc: 'parkersp', color: '#ff8f7d', description: '穿过太阳日冕进行原位观测，位置来自小时级日心星历。' },
  { id: 'juno', name: '朱诺号', code: 'JUNO', agency: 'NASA / JPL', dataset: 'JUNO_HELIO1HR_POSITION', hzDes: '-61', ssc: 'juno', color: '#f5d98b', description: '在木星附近开展极轨科学观测，本页只展示其日心位置。' },
  { id: 'solarorbiter', name: '太阳轨道飞行器', code: 'SOLAR ORBITER', agency: 'ESA / NASA', dataset: 'SOLO_HELIO1HR_POSITION', hzDes: '-144', ssc: 'solarorbiter', color: '#74e6b1', description: '靠近太阳并逐步提高轨道倾角，用于研究太阳与日球层。' },
  { id: 'juice', name: '木星冰卫星探测器', code: 'JUICE', agency: 'ESA', dataset: 'JUICE_HELIO1HR_POSITION', hzDes: '-28', ssc: 'juice', color: '#9eb7ff', description: '前往木星系统，计划详细研究木卫二、木卫三与木卫四。' },
  { id: 'bepicolombo', name: '贝皮科伦坡号', code: 'BEPICOLOMBO', agency: 'ESA / JAXA', dataset: 'BEPICOLOMBO_HELIO1HR_POSITION', hzDes: '-121', ssc: 'bepicolombo', color: '#e8b58c', description: '由 ESA 与 JAXA 合作的水星任务，由多个模块组成。' },
  { id: 'psyche', name: '灵神星轨道器', code: 'PSYCHE', agency: 'NASA / JPL', dataset: 'PSYCHE_HELIO1HR_POSITION', hzDes: '-255', ssc: 'psyche', color: '#89d8c5', description: '前往金属小行星灵神星，研究其成分与形成历史。' },
  { id: 'maven', name: 'MAVEN', code: 'MAVEN', agency: 'NASA', source: 'NASA JPL Horizons', dataset: '-202', horizons: '-202', status: 'ended', ended_at: '2026-06-03', last_contact_at: '2025-12-06', ephemeris_end: '2026-03-01T00:58:50.815Z', horizonsWindow: ['2026-02-28', '2026-03-01 00:50'], color: '#dd8f9d', description: '研究火星大气逃逸。NASA 于 2026-06-03 宣布任务结束；本页保留 Horizons 最后公开预测轨道，不代表当前位置。' },
  { id: 'soho', name: '太阳和日球层天文台', code: 'SOHO', agency: 'ESA / NASA', source: 'NASA JPL Horizons', dataset: '-21', horizons: '-21', color: '#8fe1d3', description: '在日地 L1 附近持续观测太阳，位置来自 NASA JPL Horizons 当前小时级星历。' },
];

const earthMissions = [
  { id: 'iss', name: '国际空间站', code: 'ISS', agency: 'NASA / ROSCOSMOS / ESA / JAXA / CSA', ssc: 'iss', color: '#77e4f4', description: '近地轨道载人空间站；轨道由 TLE 与 SSC 星历共同展示。' },
  { id: 'mms1', name: '磁层多尺度任务 1', code: 'MMS 1', agency: 'NASA', ssc: 'mms1', color: '#b5a2ff', description: '四艘相同航天器组成编队，研究磁层重联。' },
  { id: 'goes16', name: 'GOES-16', code: 'GOES 16', agency: 'NOAA / NASA', ssc: 'goes16', color: '#74e6b1', description: '地球静止轨道气象卫星，提供西半球观测。' },
];

async function request(url, options = {}, attempts = 2) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(45000) });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (error.status === 403 || error.status === 404 || attempt === attempts - 1) break;
      await new Promise((resolve) => setTimeout(resolve, 600 * 2 ** attempt));
    }
  }
  throw lastError;
}

async function fetchJSON(url, options = {}, attempts = 2) {
  return (await request(url, options, attempts)).json();
}

async function fetchText(url, options = {}, attempts = 2) {
  return (await request(url, options, attempts)).text();
}

async function writeJSON(name, value) {
  await mkdir(dataDir, { recursive: true });
  const target = resolve(dataDir, name);
  const temporary = `${target}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value)}\n`, 'utf8');
  await rename(temporary, target);
}

function typedValue(value) {
  if (Array.isArray(value) && value.length > 1) return value[1];
  return value;
}

function listValue(value) {
  const inner = typedValue(value);
  return Array.isArray(inner) ? inner : inner == null ? [] : [inner];
}

function objectList(value) {
  return listValue(value).map(typedValue);
}

function isoValue(value) {
  const raw = typedValue(value);
  return typeof raw === 'string' ? raw : null;
}

function parseCSV(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('#'));
  if (lines.length < 1) return [];
  const first = lines[0].split(',').map((item) => item.trim());
  const headers = first[0].toLowerCase() === 'time'
    ? first
    : ['Time', 'RAD_AU', 'SE_LAT', 'SE_LON', 'HG_LAT', 'HG_LON', 'HGI_LAT', 'HGI_LON'];
  return lines.slice(first[0].toLowerCase() === 'time' ? 1 : 0).map((line) => {
    const values = line.split(',');
    return Object.fromEntries(headers.map((header, index) => [header, values[index]?.trim() ?? '']));
  });
}

function sphericalToCartesian(radiusAu, latitude, longitude) {
  const lat = latitude * Math.PI / 180;
  const lon = longitude * Math.PI / 180;
  const planar = radiusAu * Math.cos(lat);
  return [planar * Math.cos(lon), planar * Math.sin(lon), radiusAu * Math.sin(lat)];
}

async function fetchHapiTrajectory(dataset) {
  const start = new Date(Date.now() - 24 * 3600000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const end = new Date(Date.now() + 24 * 3600000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const params = new URLSearchParams({ id: dataset, 'time.min': start, 'time.max': end, format: 'csv' });
  const response = await request(`https://cdaweb.gsfc.nasa.gov/hapi/data?${params}`, { headers: { Accept: 'text/csv' } });
  const text = await response.text();
  if (/1201|No data/i.test(text.slice(0, 500))) return { trajectory: [], warning: '所选时间范围无数据' };
  const rows = parseCSV(text);
  const trajectory = rows.flatMap((row) => {
    const radius = Number(row.RAD_AU);
    const latitude = Number(row.HGI_LAT);
    const longitude = Number(row.HGI_LON);
    if (!Number.isFinite(radius) || !Number.isFinite(latitude) || !Number.isFinite(longitude) || !row.Time) return [];
    return [{
      sample_time: new Date(row.Time).toISOString(),
      position_au: sphericalToCartesian(radius, latitude, longitude),
      radius_au: radius,
      latitude_hgi: latitude,
      longitude_hgi: longitude,
      coordinate_frame: 'HGI',
      units: 'AU, degree',
      provenance: new Date(row.Time).getTime() > Date.now() ? 'predictive' : 'science archive',
    }];
  }).sort((a, b) => Date.parse(a.sample_time) - Date.parse(b.sample_time));
  return { trajectory, warning: trajectory.length ? null : '接口未返回可解析的位置记录' };
}

async function fetchHorizonsTrajectory(mission) {
  const [windowStart, windowEnd] = mission.horizonsWindow ?? [
    new Date(Date.now() - 24 * 3600000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    new Date(Date.now() + 24 * 3600000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
  ];
  const params = new URLSearchParams({
    format: 'json', COMMAND: `'${mission.horizons}'`, OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS',
    CENTER: '@sun', START_TIME: windowStart, STOP_TIME: windowEnd, STEP_SIZE: '1 h',
    REF_PLANE: 'ECLIPTIC', REF_SYSTEM: 'J2000', OUT_UNITS: 'AU-D', CSV_FORMAT: 'YES',
    VEC_TABLE: '2', VEC_CORR: 'NONE', TIME_TYPE: 'UT',
  });
  const officialURL = `https://ssd.jpl.nasa.gov/api/horizons.api?${params}`;
  let payload;
  let fallback = false;
  let primaryError;
  try {
    payload = await fetchJSON(officialURL, { headers: { Accept: 'application/json' } }, 1);
  } catch (error) {
    primaryError = error.message;
    fallback = true;
    const proxyURL = `https://proxy.jiuchu.top/proxy?url=${encodeURIComponent(officialURL)}`;
    payload = await fetchJSON(proxyURL, { headers: { Accept: 'application/json' } }, 1);
  }
  if (payload.signature?.source !== 'NASA/JPL Horizons API') throw new Error('Horizons 返回来源校验失败');
  if (payload.error) throw new Error(payload.error);
  const block = payload.result?.match(/\$\$SOE([\s\S]*?)\$\$EOE/)?.[1];
  if (!block) throw new Error('Horizons 未返回星历数据段');
  const months = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  const obliquity = 84381.448 / 3600 * Math.PI / 180;
  const trajectory = block.trim().split(/\r?\n/).flatMap((line) => {
    const cells = line.split(',').map((cell) => cell.trim());
    const date = cells[1]?.match(/(\d{4})-([A-Za-z]{3})-(\d{2}) (\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
    const values = cells.slice(2, 8).map(Number);
    if (!date || !values.every(Number.isFinite)) return [];
    const seconds = Number(date[6]);
    const sampleTime = new Date(Date.UTC(Number(date[1]), months[date[2]], Number(date[3]), Number(date[4]), Number(date[5]), Math.floor(seconds), Math.round(seconds % 1 * 1000)));
    if (!Number.isFinite(sampleTime.getTime())) return [];
    const [x, y, z, vx, vy, vz] = values;
    const positionAu = [x, y * Math.cos(obliquity) - z * Math.sin(obliquity), y * Math.sin(obliquity) + z * Math.cos(obliquity)];
    const velocityAuDay = [vx, vy * Math.cos(obliquity) - vz * Math.sin(obliquity), vy * Math.sin(obliquity) + vz * Math.cos(obliquity)];
    const radius = Math.hypot(...positionAu);
    return [{
      sample_time: sampleTime.toISOString(),
      time_scale: 'UTC',
      position_au: positionAu,
      velocity_au_d: velocityAuDay,
      radius_au: radius,
      latitude_hgi: Math.asin(positionAu[2] / radius) * 180 / Math.PI,
      longitude_hgi: Math.atan2(positionAu[1], positionAu[0]) * 180 / Math.PI,
      coordinate_frame: 'HGI',
      units: 'AU, AU/day, degree',
      provenance: mission.status === 'ended' ? 'last prediction' : 'predictive',
    }];
  }).sort((a, b) => Date.parse(a.sample_time) - Date.parse(b.sample_time));
  return { trajectory, fallback, primaryError, warning: trajectory.length ? null : 'Horizons 未返回可解析的位置记录' };
}

/* CDAWeb 超时时改用的 Horizons 备用线路。Horizons 会间歇返回整段系统公告
   （payload.error），同一查询重试即可通过，所以按可重试错误连试三次。 */
async function horizonsBackup(des, status) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt) await new Promise((rest) => setTimeout(rest, 4000));
    try {
      const data = await fetchHorizonsTrajectory({ horizons: des, status });
      if (data.trajectory.length) return data;
      lastError = new Error('Horizons 未返回可解析的位置记录');
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('Horizons 未返回星历');
}

function nearestPast(points) {
  const eligible = points.filter((point) => Date.parse(point.sample_time) <= Date.now());
  return eligible.at(-1) ?? points[0] ?? null;
}

/* sscweb.gsfc.nasa.gov 从 Actions runner 出口间歇性连不上（12-15 三拍里两拍全红），
   而它一红就把整拍的提交掐掉，所以 SSC 的两处取数都按分钟级窗口重试。 */
async function retrySSC(label, work, rounds = 3) {
  let lastError;
  for (let round = 0; round < rounds; round += 1) {
    if (round) await new Promise((rest) => setTimeout(rest, 20000));
    try {
      const out = await work();
      if (out?.length) return out;
      lastError = new Error(`${label} 未返回记录`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error(`${label} 取数失败`);
}

async function fetchSSCPositions(id) {
  const start = new Date(Date.now() - 30 * 60000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = new Date(Date.now() + 30 * 60000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const url = `https://sscweb.gsfc.nasa.gov/WS/sscr/2/locations/${id}/${start},${end}/gse/?resolutionFactor=1`;
  const payload = await fetchJSON(url, { headers: { Accept: 'application/json', Origin: 'https://jiuchu.github.io' } });
  const result = payload?.[1]?.Result?.[1];
  if (!result || result.StatusCode !== 'SUCCESS') throw new Error(result?.StatusCode ?? 'SSC 未返回成功状态');
  const records = objectList(result.Data);
  return records.flatMap((record) => {
    if (!record?.Id || !record.Coordinates) return [];
    const coordinates = objectList(record.Coordinates);
    const times = objectList(record.Time).filter((value) => typeof value === 'string');
    const coordinate = coordinates[0];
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
        position_au: [x / 149597870.7, ys[index] / 149597870.7, zs[index] / 149597870.7],
        radius_km: radial[index],
        coordinate_frame: coordinate.CoordinateSystem ?? 'GSE',
        units: 'km',
        provenance: new Date(times[index]).getTime() > Date.now() ? 'predictive' : 'definitive',
      }];
    });
  }).sort((a, b) => Date.parse(a.sample_time) - Date.parse(b.sample_time));
}

async function mapLimit(items, limit, worker) {
  const output = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      output[index] = await worker(items[index], index);
    }
  }));
  return output;
}

/* CDAWeb 抽风时沿用上一份 missions.json 的轨迹，和 celestrak_stations 那套 retained
   同一口径：48 小时内的旧快照算可用，超了就照实失败，不让页面显示没有出处的位置。 */
const RETAIN_LIMIT_MS = 48 * 3600000;
let previousMissionsFile;

async function previousMissionsSnapshot() {
  if (previousMissionsFile === undefined) {
    try {
      previousMissionsFile = JSON.parse(await readFile(resolve(dataDir, 'missions.json'), 'utf8'));
    } catch (error) {
      previousMissionsFile = null;
    }
  }
  return previousMissionsFile;
}

async function retainWindow() {
  const previous = await previousMissionsSnapshot();
  const age = Date.parse(generatedAt) - Date.parse(previous?.generated_at);
  if (!Number.isFinite(age) || age > RETAIN_LIMIT_MS) throw new Error('上一份快照超过 48 小时或不可读');
  return previous;
}

async function retainMission(id) {
  const previous = await retainWindow();
  const item = (previous.missions || []).find((mission) => mission.id === id);
  if (!item || !Array.isArray(item.trajectory) || item.trajectory.length < 2) throw new Error('上一份里没有这条轨迹');
  return { trajectory: item.trajectory, position: item.position ?? null, fetched_at: item.fetched_at ?? previous.generated_at };
}

async function retainEarthPosition() {
  const previous = await retainWindow();
  const point = previous.earth_position;
  if (!point || !Array.isArray(point.position_au) || !point.position_au.every(Number.isFinite)) throw new Error('上一份里没有地球位置');
  return { position: point, fetched_at: previous.generated_at };
}

async function buildMissions() {
  let earth = null;
  let earthRetained = null;
  try {
    earth = await fetchHapiTrajectory('EARTH_HELIO1HR_POSITION');
    statuses.hapi_earth = { ok: true, count: earth.trajectory.length, fetched_at: generatedAt };
  } catch (error) {
    let hzError;
    try {
      const alt = await horizonsBackup('399');
      earth = alt;
      statuses.hapi_earth = {
        ok: true, count: alt.trajectory.length, source: 'NASA JPL Horizons', fallback: true,
        warning: 'CDAWeb 暂时不可用，地球位置改用 NASA JPL Horizons 星历',
        primary_error: error.message, fetched_at: generatedAt, attempted_at: generatedAt,
      };
    } catch (altError) {
      hzError = altError.message;
      try {
        earthRetained = await retainEarthPosition();
        statuses.hapi_earth = {
          ok: true, count: 1, source: 'HAPI', fallback: true, retained: true,
          warning: 'CDAWeb 暂时不可用，地球位置沿用上一份快照',
          primary_error: `${error.message}; Horizons 备用线路也不可用：${hzError}`,
          fetched_at: earthRetained.fetched_at, attempted_at: generatedAt,
        };
      } catch (fallbackError) {
        statuses.hapi_earth = { ok: false, error: `${error.message}; Horizons 备用线路也不可用：${hzError}; 备用快照不可用：${fallbackError.message}`, fetched_at: generatedAt };
      }
    }
  }

  const results = await mapLimit(missions, 3, async (mission) => {
    const { horizons, horizonsWindow, hzDes, ...metadata } = mission;
    const source = horizons ? 'NASA JPL Horizons' : 'HAPI';
    const statusKey = `${horizons ? 'horizons' : 'hapi'}_${mission.id}`;
    try {
      const data = horizons ? await fetchHorizonsTrajectory(mission) : await fetchHapiTrajectory(mission.dataset);
      const position = nearestPast(data.trajectory);
      statuses[statusKey] = {
        ok: Boolean(position), count: data.trajectory.length, warning: data.warning,
        ...(mission.status ? { status: mission.status } : {}),
        ...(data.fallback ? { fallback: true, primary_error: data.primaryError } : {}),
        fetched_at: generatedAt,
      };
      return { ...metadata, category: 'deep', source, fetched_at: generatedAt, position, trajectory: data.trajectory, warning: data.warning };
    } catch (error) {
      if (horizons) {
        statuses[statusKey] = { ok: false, error: error.message, fetched_at: generatedAt };
        return { ...metadata, category: 'deep', source, fetched_at: generatedAt, position: null, trajectory: [], warning: error.message };
      }
      let hzError;
      if (hzDes) {
        const hzWarning = 'CDAWeb 暂时不可用，位置改用 NASA JPL Horizons 星历';
        try {
          const alt = await horizonsBackup(hzDes, mission.status);
          const position = nearestPast(alt.trajectory);
          statuses[statusKey] = {
            ok: Boolean(position), count: alt.trajectory.length, source: 'NASA JPL Horizons',
            fallback: true, warning: hzWarning, primary_error: error.message,
            fetched_at: generatedAt, attempted_at: generatedAt,
            ...(mission.status ? { status: mission.status } : {}),
          };
          return { ...metadata, dataset: hzDes, category: 'deep', source: 'NASA JPL Horizons', fallback: true, fetched_at: generatedAt, position, trajectory: alt.trajectory, warning: hzWarning };
        } catch (altError) {
          hzError = altError.message;
        }
      }
      const primaryErrorText = hzError ? `${error.message}; Horizons 备用线路也不可用：${hzError}` : error.message;
      try {
        const retained = await retainMission(mission.id);
        statuses[statusKey] = {
          ok: true, count: retained.trajectory.length, source: 'HAPI',
          fallback: true, retained: true,
          warning: 'CDAWeb 暂时不可用，位置沿用上一份快照',
          primary_error: primaryErrorText, fetched_at: retained.fetched_at, attempted_at: generatedAt,
          ...(mission.status ? { status: mission.status } : {}),
        };
        return { ...metadata, category: 'deep', source, fetched_at: retained.fetched_at, position: retained.position, trajectory: retained.trajectory, retained: true, warning: 'CDAWeb 暂时不可用，位置沿用上一份快照' };
      } catch (fallbackError) {
        statuses[statusKey] = { ok: false, error: `${primaryErrorText}; 备用快照不可用：${fallbackError.message}`, fetched_at: generatedAt };
        return { ...metadata, category: 'deep', source, fetched_at: generatedAt, position: null, trajectory: [], warning: primaryErrorText };
      }
    }
  });

  const earthResults = await mapLimit(earthMissions, 2, async (mission) => {
    try {
      const trajectory = await retrySSC(mission.name, () => fetchSSCPositions(mission.ssc));
      const position = nearestPast(trajectory);
      statuses[`ssc_${mission.id}`] = { ok: Boolean(position), count: trajectory.length, fetched_at: generatedAt };
      return { ...mission, category: 'earth', source: 'SSC', dataset: mission.ssc, fetched_at: generatedAt, position, trajectory, warning: position ? null : 'SSC 未返回位置' };
    } catch (error) {
      statuses[`ssc_${mission.id}`] = { ok: false, error: error.message, fetched_at: generatedAt };
      return { ...mission, category: 'earth', source: 'SSC', dataset: mission.ssc, fetched_at: generatedAt, position: null, trajectory: [], warning: error.message };
    }
  });

  await writeJSON('missions.json', {
    generated_at: generatedAt,
    earth_position: earthRetained ? earthRetained.position : nearestPast(earth?.trajectory ?? []),
    missions: [...results, ...earthResults],
  });
}

async function buildCatalog() {
  try {
    const entries = await retrySSC('SSC 目录', async () => {
      const got = await fetchJSON('https://sscweb.gsfc.nasa.gov/WS/sscr/2/observatories', { headers: { Accept: 'application/json', Origin: 'https://jiuchu.github.io' } });
      return got?.[1]?.Observatory?.[1] ?? [];
    });
    const catalog = entries.map((entry) => {
      const item = entry?.[1] ?? {};
      const resource = typedValue(item.ResourceId);
      return {
        id: String(item.Id ?? '').toLowerCase(),
        name: item.Name ?? item.Id ?? '',
        resolution_seconds: Number(item.Resolution) || null,
        start_time: isoValue(item.StartTime),
        end_time: isoValue(item.EndTime),
        resource_id: Array.isArray(resource) ? resource.join(', ') : resource ?? null,
        source: 'NASA SSC',
      };
    }).filter((item) => item.id);
    await writeJSON('catalog.json', { generated_at: generatedAt, count: catalog.length, catalog });
    statuses.ssc_catalog = { ok: true, count: catalog.length, fetched_at: generatedAt };
  } catch (error) {
    statuses.ssc_catalog = { ok: false, error: error.message, fetched_at: generatedAt };
  }
}

async function buildEarth() {
  try {
    const objects = await fetchJSON('https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json', { headers: { Accept: 'application/json', Origin: 'https://jiuchu.github.io' } }, 1);
    if (!Array.isArray(objects) || objects.length < 1 || !objects[0]?.NORAD_CAT_ID) throw new Error('CelesTrak 未返回有效 GP 记录');
    await writeJSON('earth.json', {
      generated_at: generatedAt,
      source: 'CelesTrak GP',
      source_url: 'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json',
      group: 'stations',
      count: objects.length,
      latest_epoch: objects.map((item) => item.EPOCH).sort().at(-1),
      objects,
    });
    statuses.celestrak_stations = { ok: true, count: objects.length, fetched_at: generatedAt };
  } catch (error) {
    try {
      const previous = JSON.parse(await readFile(resolve(dataDir, 'earth.json'), 'utf8'));
      const snapshotAge = Date.parse(generatedAt) - Date.parse(previous.generated_at);
      const epochAge = Date.parse(generatedAt) - Date.parse(previous.latest_epoch);
      if (!Array.isArray(previous.objects) || previous.objects.length < 10 || !Number.isFinite(snapshotAge) || !Number.isFinite(epochAge) || snapshotAge > 48 * 3600000 || epochAge > 48 * 3600000) {
        throw new Error('上一份地球轨道快照超过 48 小时');
      }
      statuses.celestrak_stations = {
        ok: true,
        count: previous.objects.length,
        source: 'CelesTrak GP',
        fallback: true,
        retained: true,
        warning: 'CelesTrak 暂时不可用，沿用上一份快照',
        primary_error: error.message,
        fetched_at: previous.generated_at,
        attempted_at: generatedAt,
        latest_epoch: previous.latest_epoch,
      };
    } catch (fallbackError) {
      statuses.celestrak_stations = { ok: false, error: `${error.message}; 备用快照不可用：${fallbackError.message}`, fetched_at: generatedAt };
    }
  }
}

const dishLocations = {
  14: 'Goldstone', 24: 'Goldstone', 26: 'Goldstone',
  34: 'Canberra', 35: 'Canberra', 36: 'Canberra',
  43: 'Madrid', 53: 'Madrid', 54: 'Madrid', 55: 'Madrid', 63: 'Madrid', 65: 'Madrid',
};

const targetNames = {
  VGR1: '旅行者 1 号', VGR2: '旅行者 2 号', MRO: '火星勘测轨道器', KPLO: '韩国探路者月球轨道器', EURC: '欧洲空间局 Rosetta', JNO: '朱诺号', M01O: 'Mars Odyssey', M20: '火星 2020', MOM: '火星轨道任务', DSN: '深空网络',
};

async function buildDSN() {
  try {
    const payload = await fetchJSON('https://eyes.nasa.gov/dsn/data/dsn.json', { headers: { Accept: 'application/json', Origin: 'https://jiuchu.github.io' } });
    const dishes = Object.entries(payload.dishes ?? {}).map(([id, dish]) => ({
      id,
      location: dishLocations[id] ?? 'Deep Space Network',
      activity: dish.act ?? '',
      description: dish.desc ?? '',
      user: dish.user ?? '',
      targets: Object.entries(dish.tgts ?? {}).map(([code, target]) => ({ code, name: targetNames[code] ?? code, distance_km: Number(target.rng), round_trip_seconds: Number(target.rtlt) })),
      signals: (dish.sigs ?? []).map((signal) => ({ active: Boolean(signal.active), band: signal.band, direction: signal.dir, target: signal.tgt, power: signal.pwr, rate: signal.rate ?? null })),
    }));
    await writeJSON('dsn.json', { generated_at: generatedAt, sample_time: payload.time ?? generatedAt, count: dishes.length, dishes });
    statuses.dsn = { ok: true, count: dishes.length, fetched_at: generatedAt };
  } catch (error) {
    statuses.dsn = { ok: false, error: error.message, fetched_at: generatedAt };
  }
}

async function buildWeather() {
  try {
    const payload = await fetchJSON('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json', { headers: { Accept: 'application/json', Origin: 'https://jiuchu.github.io' } });
    if (!Array.isArray(payload) || payload.length < 2) throw new Error('SWPC 未返回太阳风记录');
    const samples = payload.slice(0, 180).reverse().map((sample) => ({
      sample_time: new Date(`${sample.time_tag}Z`).toISOString(),
      speed_km_s: Number(sample.proton_speed),
      density_cm3: Number(sample.proton_density),
      temperature_k: Number(sample.proton_temperature),
      source: sample.source ?? '',
    })).filter((sample) => Number.isFinite(sample.speed_km_s));
    await writeJSON('weather.json', { generated_at: generatedAt, source: 'NOAA SWPC RTSW Wind', source_url: 'https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json', count: samples.length, samples });
    statuses.swpc = { ok: true, count: samples.length, fetched_at: generatedAt };
  } catch (error) {
    statuses.swpc = { ok: false, error: error.message, fetched_at: generatedAt };
  }
}

function decodeEntities(value) {
  return value
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
}

function numberOrNull(value) {
  if (!value) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function noaaValue(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

async function fetchNOAADailyIndices() {
  const [solarText, geomagneticText] = await Promise.all([
    fetchText('https://services.swpc.noaa.gov/text/daily-solar-indices.txt'),
    fetchText('https://services.swpc.noaa.gov/text/daily-geomagnetic-indices.txt'),
  ]);
  const solar = new Map();
  for (const line of solarText.split(/\r?\n/)) {
    const cells = line.trim().split(/\s+/);
    if (cells.length < 16 || !/^\d{4}$/.test(cells[0]) || !/^\d{2}$/.test(cells[1]) || !/^\d{2}$/.test(cells[2])) continue;
    const sampleDate = `${cells[0]}-${cells[1]}-${cells[2]}`;
    solar.set(sampleDate, {
      sample_date: sampleDate,
      f107: noaaValue(cells[3]),
      ssn: noaaValue(cells[4]),
      xray_background: noaaValue(cells[8]) == null ? cells[8] || null : cells[8],
      c_flares: noaaValue(cells[9]),
      m_flares: noaaValue(cells[10]),
      x_flares: noaaValue(cells[11]),
      optical_flares_1: noaaValue(cells[13]),
      optical_flares_2: noaaValue(cells[14]),
      optical_flares_3: noaaValue(cells[15]),
      proton_flux: null,
      electron_flux: null,
    });
  }
  const geomagnetic = new Map();
  for (const line of geomagneticText.split(/\r?\n/)) {
    const match = line.match(/^(\d{4})\s+(\d{2})\s+(\d{2})\s+(.+)$/);
    if (!match) continue;
    const values = (match[4].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    if (values.length < 27) continue;
    geomagnetic.set(`${match[1]}-${match[2]}-${match[3]}`, noaaValue(values[18]));
  }
  return [...solar.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([date, record]) => ({
    ...record,
    sample_date: date,
    ap: geomagnetic.get(date) ?? null,
  })).filter((record) => Object.entries(record).some(([key, value]) => key !== 'sample_date' && value != null));
}

async function buildDailyIndices() {
  let primaryError;
  try {
    const beijingNow = new Date(Date.now() + 8 * 3600000);
    const end = beijingNow.toISOString().slice(0, 10).replaceAll('-', '');
    const start = new Date(beijingNow.getTime() - 29 * 86400000).toISOString().slice(0, 10).replaceAll('-', '');
    const params = new URLSearchParams({ starttime: start, endtime: end, nowpage: '1', pagesize: '40' });
    const response = await request(`http://www.sepc.ac.cn/gettest1.php?${params}`, { headers: { Accept: 'text/html' } });
    const html = new TextDecoder('gb18030').decode(Buffer.from(await response.arrayBuffer()));
    const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((match) => (
      [...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => decodeEntities(cell[1]))
    ));
    const records = rows.filter((cells) => /^\d{8}$/.test(cells[0] ?? '')).map((cells) => ({
      sample_date: `${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6, 8)}`,
      f107: numberOrNull(cells[1]),
      ssn: numberOrNull(cells[2]),
      xray_background: cells[3] || null,
      c_flares: numberOrNull(cells[4]),
      m_flares: numberOrNull(cells[5]),
      x_flares: numberOrNull(cells[6]),
      optical_flares_1: numberOrNull(cells[8]),
      optical_flares_2: numberOrNull(cells[9]),
      optical_flares_3: numberOrNull(cells[10]),
      proton_flux: numberOrNull(cells[11]),
      electron_flux: numberOrNull(cells[12]),
      ap: numberOrNull(cells[13]),
    })).filter((record) => Object.entries(record).some(([key, value]) => key !== 'sample_date' && value != null));
    if (!records.length) throw new Error('SEPC 未返回可解析的每日环境数据');
    await writeJSON('space-environment.json', {
      generated_at: generatedAt,
      source: '国家空间科学中心空间环境预报中心',
      source_url: 'http://www.sepc.ac.cn/dailyReport_chn.php',
      data_url: `http://www.sepc.ac.cn/gettest1.php?${params}`,
      count: records.length,
      date_range: { start: records[0].sample_date, end: records.at(-1).sample_date },
      records,
    });
    statuses.sepc_daily = { ok: true, count: records.length, source: 'SEPC', fetched_at: generatedAt };
  } catch (error) {
    primaryError = error.message;
    try {
      const records = await fetchNOAADailyIndices();
      if (!records.length) throw new Error('NOAA 未返回可解析的每日环境数据');
      await writeJSON('space-environment.json', {
        generated_at: generatedAt,
        source: 'NOAA Space Weather Prediction Center',
        source_url: 'https://www.swpc.noaa.gov/',
        data_url: 'https://services.swpc.noaa.gov/text/daily-solar-indices.txt',
        geomagnetic_data_url: 'https://services.swpc.noaa.gov/text/daily-geomagnetic-indices.txt',
        fallback_from: 'SEPC',
        count: records.length,
        date_range: { start: records[0].sample_date, end: records.at(-1).sample_date },
        records,
      });
      statuses.sepc_daily = { ok: true, count: records.length, source: 'NOAA SWPC', fallback: true, primary_error: primaryError, fetched_at: generatedAt };
    } catch (fallbackError) {
      statuses.sepc_daily = { ok: false, error: `${primaryError}; NOAA 备用失败：${fallbackError.message}`, fetched_at: generatedAt };
    }
  }
}

async function buildLaunches() {
  try {
    const params = new URLSearchParams({ limit: '24', ordering: 'net', net__gte: generatedAt });
    const payload = await fetchJSON(`https://ll.thespacedevs.com/2.3.0/launches/upcoming/?${params}`, { headers: { Accept: 'application/json' } });
    const launches = (payload.results ?? []).filter((launch) => Date.parse(launch.net) >= Date.parse(generatedAt) && ![6, 7, 8].includes(launch.status?.id)).map((launch) => ({
      id: launch.id,
      name: launch.name,
      net: launch.net,
      window_start: launch.window_start,
      window_end: launch.window_end,
      status: launch.status?.name ?? '',
      status_id: launch.status?.id ?? null,
      provider: launch.launch_service_provider?.name ?? '',
      provider_abbrev: launch.launch_service_provider?.abbrev ?? '',
      rocket: launch.rocket?.configuration?.name ?? '',
      mission: launch.mission?.name ?? '',
      orbit: launch.mission?.orbit?.name ?? '',
      pad: launch.pad?.name ?? '',
      site: launch.pad?.location?.name ?? '',
      latitude: launch.pad?.latitude ?? null,
      longitude: launch.pad?.longitude ?? null,
      url: launch.url ?? '',
      last_updated: launch.last_updated ?? null,
    }));
    await writeJSON('launches.json', { generated_at: generatedAt, source: 'Launch Library 2', source_url: 'https://thespacedevs.com/llapi', upstream_count: payload.count ?? launches.length, count: launches.length, launches });
    statuses.launch_library = { ok: true, count: launches.length, upstream_count: payload.count ?? null, fetched_at: generatedAt };
  } catch (error) {
    statuses.launch_library = { ok: false, error: error.message, fetched_at: generatedAt };
  }
}

async function main() {
  const started = Date.now();
  await Promise.all([buildMissions(), buildCatalog(), buildEarth(), buildDSN(), buildWeather(), buildDailyIndices(), buildLaunches()]);
  const manifest = {
    generated_at: generatedAt,
    duration_ms: Date.now() - started,
    note: '公开数据快照；失败源保留上一份文件并在状态中标记。',
    statuses,
  };
  await writeJSON('manifest.json', manifest);
  const optionalSources = new Set(['sepc_daily']);
  const failures = Object.entries(statuses).filter(([name, status]) => !status.ok && !optionalSources.has(name));
  console.log(`数据快照已更新：${generatedAt}`);
  for (const [name, status] of Object.entries(statuses)) {
    const level = status.ok ? 'OK' : optionalSources.has(name) ? 'WARN' : 'FAIL';
    const detail = status.retained ? `${status.count} 条（沿用 ${status.fetched_at} 快照；主线路：${status.primary_error}）` : status.fallback ? `${status.count} 条（${status.source ? `${status.source} 备用` : '备用线路'}；主线路：${status.primary_error}）` : status.count ?? status.error ?? status.warning ?? '';
    console.log(`${level} ${name}: ${detail}`);
  }
  if (failures.length) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
