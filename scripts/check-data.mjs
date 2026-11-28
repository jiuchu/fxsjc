import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = resolve(root, 'public/data');
const required = ['manifest.json', 'sources.json', 'catalog.json', 'missions.json', 'earth.json', 'dsn.json', 'weather.json', 'space-environment.json', 'launches.json'];

async function read(name) {
  return JSON.parse(await readFile(resolve(dataDir, name), 'utf8'));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const files = await Promise.all(required.map(read));
const [manifest, sources, catalog, missionData, earth, dsn, weather, spaceEnvironment, launches] = files;

assert(Number.isFinite(Date.parse(manifest.generated_at)), 'manifest 缺少有效生成时间');
assert(Array.isArray(sources.sources) && sources.sources.length >= 8, '来源清单不完整');
assert(Array.isArray(catalog.catalog) && catalog.catalog.length > 250, 'SSC 目录数量异常');
assert(Array.isArray(missionData.missions) && missionData.missions.length >= 10, '任务数量异常');
assert(missionData.missions.filter((mission) => mission.position).length >= 8, '可用深空位置少于 8 条');
assert(missionData.earth_position?.coordinate_frame === 'HGI' && Array.isArray(missionData.earth_position.position_au), '地球日心位置缺失');
assert(Array.isArray(earth.objects) && earth.objects.length >= 10, 'CelesTrak 空间站根数不足');
assert(earth.objects.every((item) => item.NORAD_CAT_ID && item.EPOCH && Number.isFinite(item.MEAN_MOTION)), 'GP 根数缺少必要字段');
assert(dsn.dishes.some((dish) => dish.targets.length > 0), 'DSN 没有目标记录');
assert(weather.samples.length >= 60 && weather.samples.every((sample) => Number.isFinite(sample.speed_km_s)), '太阳风数据异常');
assert(Array.isArray(spaceEnvironment.records) && spaceEnvironment.records.length >= 7, '每日环境数据不足');
assert(spaceEnvironment.records.every((record) => /^\d{4}-\d{2}-\d{2}$/.test(record.sample_date) && Number.isFinite(Date.parse(record.sample_date))), '每日环境数据含无效日期');
assert(spaceEnvironment.records.some((record) => Number.isFinite(record.f107) && Number.isFinite(record.ap)), '每日环境数据缺少 F10.7 或 Ap 指数');
assert(launches.launches.length >= 5, '未来发射记录不足');
assert(launches.launches.every((launch) => Date.parse(launch.net) >= Date.parse(launches.generated_at)), '发射列表混入过去任务');

for (const mission of missionData.missions) {
  for (const point of mission.trajectory) {
    assert(Number.isFinite(Date.parse(point.sample_time)), `${mission.id} 含无效采样时间`);
    assert(Array.isArray(point.position_au) && point.position_au.length === 3 && point.position_au.every(Number.isFinite), `${mission.id} 含无效坐标`);
    assert(point.coordinate_frame && point.units && point.provenance, `${mission.id} 缺少数据口径`);
  }
}

console.log(`数据检查通过：${catalog.catalog.length} 个 SSC 目标，${missionData.missions.length} 个重点任务，${earth.objects.length} 个空间站根数，${weather.samples.length} 条太阳风，${spaceEnvironment.records.length} 天每日环境数据，${launches.launches.length} 次未来发射。`);
