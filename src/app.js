import './styles.css';
import { SpaceScene } from './scene.js';
import {
  catalogMission, displayEarthName, earthState, escapeHTML, fetchLiveSSC, formatAu, formatBeijing,
  formatClock, formatDistanceKm, loadJSON, pointAt, sourceURL,
} from './data.js';
import {
  bindWeatherChart, renderDSN, renderLaunches, renderMissionDetail, renderViewOverview,
  renderWeather, updateCountdowns,
} from './views.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const viewMeta = {
  solar: { eyebrow: 'HELIOCENTRIC / HGI', title: '太阳系', description: '深空任务日心位置 · 距离采用对数压缩', source: 'NASA HAPI · NASA SSC · CelesTrak' },
  earth: { eyebrow: 'GEOCENTRIC / TEME + GSE', title: '地球轨道', description: '空间站 TLE 推算与 SSC 近地星历 · 轨道半径按真实比例', source: 'CelesTrak GP · NASA SSC' },
  dsn: { eyebrow: 'DEEP SPACE NETWORK / LINK STATUS', title: '深空网络', description: '天线、目标、距离与往返光行时', source: 'NASA DSN Now' },
  weather: { eyebrow: 'SOLAR WIND / DAILY INDICES', title: '空间天气', description: '太阳风分钟级记录与每日环境指数', source: 'NOAA SWPC · 国家空间科学中心 SEPC' },
  launches: { eyebrow: 'LAUNCH LIBRARY 2 / FUTURE NET', title: '发射计划', description: '未来发射任务与状态', source: 'Launch Library 2' },
};

const state = {
  view: 'solar',
  filter: 'all',
  query: '',
  selectedId: null,
  selectedMission: null,
  selectedPoint: null,
  timeOffset: 0,
  baseTime: Date.now(),
  scale: 'log',
  missionData: { generated_at: null, missions: [], earth_position: null },
  catalog: { catalog: [] },
  earth: { objects: [] },
  dsn: { dishes: [] },
  weather: { samples: [] },
  spaceEnvironment: { records: [] },
  launches: { launches: [] },
  manifest: { statuses: {} },
  sources: [],
  extraMissions: [],
};

let scene;
let toastTimer;

const dsnCodes = { voyager1: 'VGR1', voyager2: 'VGR2', juno: 'JNO', newhorizons: 'NHPC', psp: 'PSP', maven: 'MAV', solarorbiter: 'SOLO', juice: 'JUICE', bepicolombo: 'BEPI', psyche: 'PSYCHE' };

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 3600);
}

function earthTargets() {
  return state.earth.objects.map((object) => ({
    id: `norad-${object.NORAD_CAT_ID}`,
    name: displayEarthName(object.OBJECT_NAME),
    code: object.OBJECT_NAME,
    agency: 'CelesTrak GP',
    category: 'earth-gp',
    source: 'CelesTrak',
    color: object.OBJECT_NAME.includes('ISS') ? '#77e4f4' : object.OBJECT_NAME.includes('CSS') ? '#ffc46b' : '#8aa8b8',
    description: '由 OMM 轨道根数实时推算；根数时刻不等于当前采样时刻。',
    object,
    trajectory: [],
  }));
}

function allTargets(includeCatalog = false) {
  const targets = [...state.missionData.missions, ...state.extraMissions, ...earthTargets()];
  if (!includeCatalog) return targets;
  const known = new Set(targets.map((target) => target.id));
  return [...targets, ...state.catalog.catalog.filter((item) => !known.has(item.id)).map(catalogMission)];
}

function findTarget(id) {
  return allTargets(true).find((target) => target.id === id) ?? null;
}

function selectedTime() {
  return new Date(state.baseTime + state.timeOffset * 3600000);
}

function targetPoint(target, time = selectedTime()) {
  if (!target) return null;
  if (target.category === 'earth-gp') return earthState(target.object, time);
  return pointAt(target.trajectory, time);
}

function targetDistance(target, point) {
  if (point?.radius_au != null) return formatAu(point.radius_au);
  if (point?.radius_km != null) return formatDistanceKm(point.radius_km);
  if (point?.position_km) return formatDistanceKm(Math.hypot(...point.position_km));
  return '无快照';
}

function missionSymbol() {
  return '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"></circle><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-35 12 12)"></ellipse></svg>';
}

function renderMissionList() {
  const query = state.query.trim().toLowerCase();
  let targets = allTargets(Boolean(query));
  if (query) targets = targets.filter((target) => `${target.name} ${target.code} ${target.id}`.toLowerCase().includes(query));
  if (state.filter === 'deep') targets = targets.filter((target) => target.category === 'deep');
  if (state.filter === 'earth') targets = targets.filter((target) => target.category === 'earth' || target.category === 'earth-gp');
  const groups = [
    ['深空任务', targets.filter((target) => target.category === 'deep')],
    ['地球轨道', targets.filter((target) => target.category === 'earth' || target.category === 'earth-gp')],
    ['SSC 目录', targets.filter((target) => target.category === 'catalog')],
  ].filter(([, items]) => items.length);
  $('#catalog-count').textContent = `${state.catalog.catalog.length} 个可查`;
  if (!groups.length) {
    $('#mission-list').innerHTML = '<div class="empty-list">没有匹配的目标。<br>可尝试英文名、任务代号或 NORAD 编号。</div>';
    return;
  }
  $('#mission-list').innerHTML = groups.map(([title, items]) => `<div class="mission-group-title">${title} · ${items.length}</div>${items.map((target) => {
    const point = targetPoint(target);
    return `<button class="mission-item ${target.id === state.selectedId ? 'active' : ''}" data-target="${escapeHTML(target.id)}" style="--mission-color:${target.color}"><span class="mission-symbol">${missionSymbol()}</span><span class="mission-copy"><strong>${escapeHTML(target.name)}</strong><small>${escapeHTML(target.code)}</small></span><span class="mission-distance">${escapeHTML(targetDistance(target, point))}</span></button>`;
  }).join('')}`).join('');
  $$('#mission-list [data-target]').forEach((button) => button.addEventListener('click', () => selectTarget(button.dataset.target)));
}

function dsnForMission(mission) {
  const code = dsnCodes[mission?.id];
  if (!code) return null;
  for (const dish of state.dsn.dishes) {
    const target = dish.targets.find((item) => item.code === code);
    if (target) return { ...target, dish };
  }
  return null;
}

function renderDetail() {
  const target = state.selectedMission;
  if (!target && ['dsn', 'weather', 'launches'].includes(state.view)) {
    $('#detail-content').innerHTML = renderViewOverview(state.view, state);
    $('#detail-panel').classList.remove('has-selection');
    return;
  }
  state.selectedPoint = targetPoint(target);
  $('#detail-content').innerHTML = renderMissionDetail(target, state.selectedPoint, { dsn: dsnForMission(target) });
  $('#detail-panel').classList.toggle('has-selection', Boolean(target));
}

async function selectTarget(id, options = {}) {
  const target = findTarget(id);
  if (!target) return;
  state.selectedId = id;
  state.selectedMission = target;
  if (target.category === 'deep') switchView('solar');
  else if (target.category !== 'catalog') switchView('earth');
  else {
    switchView('earth');
    target.warning = '正在从 NASA SSC 按需读取星历…';
    renderDetail();
    try {
      const trajectory = await fetchLiveSSC(target.id, selectedTime(), 30);
      target.trajectory = trajectory;
      target.position = pointAt(trajectory, Date.now());
      target.fetched_at = new Date().toISOString();
      target.warning = trajectory.length ? null : 'SSC 当前没有返回可解析的位置记录。';
      if (!state.extraMissions.includes(target)) state.extraMissions.push(target);
      scene?.setEarthData(state.earth.objects, [...state.missionData.missions, ...state.extraMissions]);
    } catch (error) {
      target.warning = `按需读取失败：${error.message}`;
    }
  }
  scene?.setSelected(id);
  scene?.updateTime(selectedTime());
  renderMissionList();
  renderDetail();
  $('.workspace').classList.remove('mobile-rail-open');
  if (!options.initial) history.replaceState(null, '', `#${encodeURIComponent(id)}`);
}

function switchView(view) {
  if (!viewMeta[view]) return;
  state.view = view;
  $$('.view-tab').forEach((button) => {
    const active = button.dataset.view === view;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  const meta = viewMeta[view];
  $('#view-eyebrow').textContent = meta.eyebrow;
  $('#view-title').textContent = meta.title;
  $('#view-description').textContent = view === 'solar' && state.scale === 'linear' ? '深空任务日心位置 · 线性距离，内太阳系目标会靠近中心' : meta.description;
  $('#footer-source').textContent = meta.source;
  const dataMode = !['solar', 'earth'].includes(view);
  $('.workspace').classList.toggle('data-mode', dataMode);
  $('.scene-container').classList.toggle('data-active', dataMode);
  $('#space-canvas').style.opacity = dataMode ? '.16' : '1';
  $('#timeline').hidden = dataMode;
  $('#scale-legend').hidden = dataMode;
  $('#scale-button').hidden = view !== 'solar';
  $('#focus-button').hidden = dataMode;
  $('#reset-camera').hidden = dataMode;
  $('#data-view').hidden = !dataMode;
  if (dataMode) {
    if (view === 'dsn') $('#data-view').innerHTML = renderDSN(state.dsn);
    if (view === 'weather') {
      $('#data-view').innerHTML = renderWeather(state.weather, state.spaceEnvironment);
      bindWeatherChart($('#data-view'));
    }
    if (view === 'launches') $('#data-view').innerHTML = renderLaunches(state.launches);
    scene?.setMode('data');
    $('#visible-count').textContent = view === 'dsn' ? `${state.dsn.dishes.filter((dish) => dish.targets.length).length} 站` : view === 'weather' ? `${state.weather.samples.length} 条` : `${state.launches.launches.length} 次`;
  } else {
    scene?.setMode(view);
    $('#visible-count').textContent = view === 'solar' ? `${state.missionData.missions.filter((mission) => mission.category === 'deep' && mission.trajectory.length).length} 艘` : `${state.earth.objects.length + state.missionData.missions.filter((mission) => mission.category === 'earth' && mission.id !== 'iss' && mission.trajectory.length).length} 个`;
  }
  renderMissionList();
  renderDetail();
}

function updateTimeline(value) {
  state.timeOffset = Math.max(-24, Math.min(24, Number(value)));
  $('#time-slider').value = String(state.timeOffset);
  const time = selectedTime();
  const predicted = time.getTime() > Date.now();
  $('#timeline-time').textContent = `${formatBeijing(time, true)} · ${predicted ? '预测' : state.timeOffset === 0 ? '当前' : '历史'}`;
  scene?.updateTime(time);
  if (state.selectedMission) {
    state.selectedPoint = targetPoint(state.selectedMission, time);
    renderDetail();
  }
}

function resetTime() {
  state.baseTime = Date.now();
  state.timeOffset = 0;
  updateTimeline(0);
}

function renderSources() {
  const statusFor = {
    ssc: ['ssc_catalog', 'ssc_iss'], hapi: ['hapi_voyager1', 'hapi_newhorizons'], celestrak: ['celestrak_stations'],
    dsn: ['dsn'], swpc: ['swpc'], ll2: ['launch_library'], sepc: ['sepc_daily'],
  };
  $('#source-list').innerHTML = state.sources.map((source) => {
    const keys = statusFor[source.id];
    const statuses = keys?.map((key) => state.manifest.statuses?.[key]).filter(Boolean) ?? [];
    const ok = statuses.length ? statuses.every((status) => status.ok) : null;
    const latest = statuses.map((status) => status.fetched_at).sort().at(-1);
    const statusText = ok == null ? '参考资料' : ok ? '已接入' : '上游异常';
    return `<a class="source-card" href="${source.url}" target="_blank" rel="noopener noreferrer"><div class="source-card-top"><strong>${escapeHTML(source.short_name)}</strong><small style="color:${ok === false ? '#ff7e8d' : ok === true ? '#74e6b1' : '#78909e'}">${statusText}</small></div><p>${escapeHTML(source.note)}</p><div class="source-card-foot"><span>${escapeHTML(source.kind)} · ${escapeHTML(source.access)}</span><span>${latest ? `${formatBeijing(latest)} 北京` : '未计入快照'}</span></div></a>`;
  }).join('');
}

function openSources() {
  renderSources();
  $('#source-drawer').classList.add('open');
  $('#source-drawer').setAttribute('aria-hidden', 'false');
  $('#drawer-backdrop').hidden = false;
  $('#close-sources').focus();
}

function closeSources() {
  $('#source-drawer').classList.remove('open');
  $('#source-drawer').setAttribute('aria-hidden', 'true');
  $('#drawer-backdrop').hidden = true;
  $('#source-button').focus();
}

function bindEvents() {
  $$('.view-tab').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.view)));
  $$('.rail-filter').forEach((button) => button.addEventListener('click', () => {
    state.filter = button.dataset.filter;
    $$('.rail-filter').forEach((item) => item.classList.toggle('active', item === button));
    renderMissionList();
  }));
  $('#mission-search').addEventListener('input', (event) => { state.query = event.target.value; renderMissionList(); });
  $('#time-slider').addEventListener('input', (event) => updateTimeline(event.target.value));
  $('#time-back').addEventListener('click', () => updateTimeline(state.timeOffset - 1));
  $('#time-forward').addEventListener('click', () => updateTimeline(state.timeOffset + 1));
  $('#time-now').addEventListener('click', resetTime);
  $('#focus-button').addEventListener('click', () => {
    if (!scene?.focusSelected()) toast('请先在目录中选择一个目标。');
  });
  $('#reset-camera').addEventListener('click', () => scene?.resetCamera());
  $('#scale-button').addEventListener('click', () => {
    state.scale = state.scale === 'log' ? 'linear' : 'log';
    $('#scale-button').textContent = state.scale === 'log' ? 'LOG' : 'LINEAR';
    $('#scale-legend').innerHTML = `<span class="legend-line"></span>${state.scale === 'log' ? '对数压缩' : '线性距离'} · 1 AU = 149,597,870.7 km`;
    scene?.setScale(state.scale);
    $('#view-description').textContent = state.scale === 'log' ? viewMeta.solar.description : '深空任务日心位置 · 线性距离，内太阳系目标会靠近中心';
  });
  $('#close-detail').addEventListener('click', () => {
    state.selectedId = null;
    state.selectedMission = null;
    scene?.setSelected(null);
    $('#detail-panel').classList.remove('has-selection');
    renderMissionList();
    renderDetail();
    history.replaceState(null, '', location.pathname + location.search);
  });
  $('#source-button').addEventListener('click', openSources);
  $('#about-button').addEventListener('click', openSources);
  $('#close-sources').addEventListener('click', closeSources);
  $('#drawer-backdrop').addEventListener('click', closeSources);
  $('#catalog-button').addEventListener('click', () => $('.workspace').classList.toggle('mobile-rail-open'));
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      event.preventDefault();
      $('.workspace').classList.add('mobile-rail-open');
      $('#mission-search').focus();
    }
    if (event.key === 'Escape') {
      if ($('#source-drawer').classList.contains('open')) closeSources();
      else $('.workspace').classList.remove('mobile-rail-open');
    }
  });
}

function updateClocks() {
  $('#utc-clock').textContent = formatClock(new Date());
  updateCountdowns($('#data-view'));
}

async function init() {
  bindEvents();
  updateClocks();
  setInterval(updateClocks, 1000);
  try {
    scene = new SpaceScene($('#space-canvas'), $('#scene-container'), $('#map-labels'), (id) => selectTarget(id));
  } catch (error) {
    console.error(error);
    $('#loading-state').innerHTML = `<strong>三维画布不可用</strong><small>${escapeHTML(error.message)}</small>`;
  }

  const names = ['manifest.json', 'sources.json', 'catalog.json', 'missions.json', 'earth.json', 'dsn.json', 'weather.json', 'space-environment.json', 'launches.json'];
  const results = await Promise.allSettled(names.map(loadJSON));
  const values = Object.fromEntries(names.map((name, index) => [name.replace('.json', ''), results[index].status === 'fulfilled' ? results[index].value : null]));
  state.manifest = values.manifest ?? { statuses: {} };
  state.sources = values.sources?.sources ?? [];
  state.catalog = values.catalog ?? { catalog: [] };
  state.missionData = values.missions ?? state.missionData;
  state.earth = values.earth ?? state.earth;
  state.dsn = values.dsn ?? state.dsn;
  state.weather = values.weather ?? state.weather;
  state.spaceEnvironment = values['space-environment'] ?? state.spaceEnvironment;
  state.launches = values.launches ?? state.launches;

  scene?.setSolarData(state.missionData);
  scene?.setEarthData(state.earth.objects, state.missionData.missions);
  $('#snapshot-time').textContent = formatBeijing(state.missionData.generated_at);
  const critical = ['ssc_catalog', 'hapi_voyager1', 'celestrak_stations', 'dsn', 'swpc', 'launch_library'];
  const healthy = critical.every((key) => state.manifest.statuses?.[key]?.ok);
  $('#sync-status').classList.add(healthy ? 'ok' : 'error');
  $('#sync-status').lastChild.textContent = healthy ? '快照就绪' : '部分源异常';
  renderMissionList();
  switchView('solar');
  $('#loading-state').classList.add('done');

  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash && findTarget(hash)) await selectTarget(hash, { initial: true });

  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length) toast(`${failed.length} 个数据文件读取失败，已保留可用的视图。`);
}

init().catch((error) => {
  console.error(error);
  $('#loading-state').innerHTML = `<strong>数据舱初始化失败</strong><small>${escapeHTML(error.message)}</small>`;
});
