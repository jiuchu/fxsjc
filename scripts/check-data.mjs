import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = resolve(root, 'public/data');
const required = ['manifest.json', 'sources.json', 'catalog.json', 'missions.json', 'earth.json', 'dsn.json', 'weather.json', 'space-environment.json', 'launches.json'];
const allowStale = process.argv.includes('--allow-stale');

async function read(name) {
  return JSON.parse(await readFile(resolve(dataDir, name), 'utf8'));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/* --allow-stale 只给取数之前的那一拍用：它放宽的全是「旧数据够不够新」，
   因为那些数据本来就该被本次取数替掉——拿它们当不合格产物会让更新链再也起不来。
   「够不够新」以外的结构判定一条不动，取数之后的那一拍仍是全严格。 */
function assertFresh(condition, message) {
  if (condition) return;
  if (allowStale) console.warn(`提醒：${message}（前置检查已放宽，本次重新取数）`);
  else throw new Error(message);
}

const files = await Promise.all(required.map(read));
const [manifest, sources, catalog, missionData, earth, dsn, weather, spaceEnvironment, launches] = files;

assert(Number.isFinite(Date.parse(manifest.generated_at)), 'manifest 缺少有效生成时间');
const generatedAt = Date.parse(manifest.generated_at);
const snapshotAgeHours = (Date.now() - generatedAt) / 3600000;
assertFresh(snapshotAgeHours <= 24, `快照已超过 24 小时（${snapshotAgeHours.toFixed(1)} 小时），请先更新数据`);
assert(Array.isArray(sources.sources) && sources.sources.length >= 8, '来源清单不完整');
assert(Array.isArray(catalog.catalog) && catalog.catalog.length > 250, 'SSC 目录数量异常');
assert(Array.isArray(missionData.missions) && missionData.missions.length >= 10, '任务数量异常');
assert(missionData.missions.filter((mission) => mission.position).length >= 8, '可用深空位置少于 8 条');
assert(missionData.earth_position?.coordinate_frame === 'HGI' && Array.isArray(missionData.earth_position.position_au), '地球日心位置缺失');
assert(Array.isArray(earth.objects) && earth.objects.length >= 10, 'CelesTrak 空间站根数不足');
assert(earth.objects.every((item) => item.NORAD_CAT_ID && item.EPOCH && Number.isFinite(item.MEAN_MOTION)), 'GP 根数缺少必要字段');
assertFresh(earth.objects.every((item) => generatedAt - Date.parse(item.EPOCH) <= 7 * 86400000), 'CelesTrak 根数超过 7 天未更新');
const earthStatus = manifest.statuses.celestrak_stations;
if (earthStatus?.retained) {
  assert(earthStatus.fetched_at === earth.generated_at, 'CelesTrak 备用快照时刻与文件不一致');
  assertFresh(generatedAt - Date.parse(earthStatus.fetched_at) <= 48 * 3600000, 'CelesTrak 备用快照超过 48 小时');
}
const dsnTargets = dsn.dishes.reduce((total, dish) => total + (dish.targets?.length ?? 0), 0);
assert(Array.isArray(dsn.dishes) && dsn.dishes.length > 0, 'DSN 天线清单为空');
if (!dsnTargets) assert(dsn.dishes.some((dish) => String(dish.activity ?? '').trim()), 'DSN 既无目标也无维护说明，判定为解析失败');
assert(weather.samples.length >= 60 && weather.samples.every((sample) => Number.isFinite(sample.speed_km_s)), '太阳风数据异常');
const weatherTimes = weather.samples.map((sample) => Date.parse(sample.sample_time)).filter(Number.isFinite);
assert(weatherTimes.length === weather.samples.length, '太阳风数据含无效时间');
assertFresh(generatedAt - Math.max(...weatherTimes) <= 2 * 3600000, '太阳风数据落后快照超过 2 小时');
assert(Array.isArray(spaceEnvironment.records) && spaceEnvironment.records.length >= 7, '每日环境数据不足');
assert(spaceEnvironment.records.every((record) => /^\d{4}-\d{2}-\d{2}$/.test(record.sample_date) && Number.isFinite(Date.parse(record.sample_date))), '每日环境数据含无效日期');
assert(spaceEnvironment.records.some((record) => Number.isFinite(record.f107) && Number.isFinite(record.ap)), '每日环境数据缺少 F10.7 或 Ap 指数');
assert(launches.launches.length >= 5, '未来发射记录不足');
assert(launches.launches.every((launch) => Date.parse(launch.net) >= Date.parse(launches.generated_at)), '发射列表混入过去任务');

for (const mission of missionData.missions) {
  if (mission.status === 'ended') {
    assert(Number.isFinite(Date.parse(mission.ended_at)), `${mission.id} 缺少任务结束日期`);
    assert(mission.trajectory.length > 0, `${mission.id} 缺少最后公开轨道`);
  } else if (mission.trajectory.length) {
    const first = Date.parse(mission.trajectory[0].sample_time);
    const last = Date.parse(mission.trajectory.at(-1).sample_time);
    if (mission.retained) {
      const fetchedAt = Date.parse(mission.fetched_at);
      assertFresh(first <= fetchedAt && fetchedAt <= last, `${mission.id} 的沿用星历没有覆盖它自己的时刻`);
      assertFresh(generatedAt - fetchedAt <= 48 * 3600000, `${mission.id} 的沿用快照超过 48 小时`);
    } else {
      assert(first <= generatedAt && generatedAt <= last, `${mission.id} 的星历没有覆盖快照时刻`);
    }
  }
  if (!mission.trajectory.length) continue;
  for (const point of mission.trajectory) {
    assert(Number.isFinite(Date.parse(point.sample_time)), `${mission.id} 含无效采样时间`);
    assert(Array.isArray(point.position_au) && point.position_au.length === 3 && point.position_au.every(Number.isFinite), `${mission.id} 含无效坐标`);
    assert(point.coordinate_frame && point.units && point.provenance, `${mission.id} 缺少数据口径`);
    if (mission.source === 'NASA JPL Horizons') {
      assert(point.coordinate_frame === 'HGI' && point.time_scale === 'UTC', `${mission.id} 的 Horizons 坐标或时间口径不正确`);
      assert(point.provenance === (mission.status === 'ended' ? 'last prediction' : 'predictive'), `${mission.id} 的 Horizons 预测标记不正确`);
    }
  }
}

const warnings = [];
if (!dsnTargets) warnings.push('DSN 当前没有排程目标，天线全部处于维护状态');
const failedSources = Object.entries(manifest.statuses ?? {}).filter(([, status]) => status && !status.ok).map(([key]) => key);
if (failedSources.length) warnings.push(`可选源异常：${failedSources.join('、')}`);
if (Number.isFinite(launches.upstream_count) && launches.upstream_count > launches.launches.length) {
  warnings.push(`发射列表显示 ${launches.launches.length} / ${launches.upstream_count} 条近期记录`);
}
for (const warning of warnings) console.warn(`提醒：${warning}`);
console.log(`数据检查通过：${catalog.catalog.length} 个 SSC 目标，${missionData.missions.length} 个重点任务，${earth.objects.length} 个空间站根数，${weather.samples.length} 条太阳风，${spaceEnvironment.records.length} 天每日环境数据，${launches.launches.length} 次未来发射。`);
