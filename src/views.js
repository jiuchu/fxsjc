import { escapeHTML, formatAu, formatBeijing, formatDistanceKm, formatLightTime, formatUTC, provenanceLabel, sourceURL } from './data.js';

function latestSample(data) {
  return data.samples?.at(-1) ?? null;
}

function weatherSelection(samples = []) {
  const valid = samples.filter((sample) => Number.isFinite(Date.parse(sample.sample_time))
    && [sample.speed_km_s, sample.density_cm3, sample.temperature_k].every(Number.isFinite))
    .sort((a, b) => Date.parse(a.sample_time) - Date.parse(b.sample_time));
  if (!valid.length) return null;
  const latest = valid.at(-1);
  let primary = valid.filter((sample) => sample.source === latest.source);
  if (primary.length < 2) primary = valid;
  const start = Date.parse(primary[0].sample_time);
  const end = Date.parse(primary.at(-1).sample_time);
  return {
    sample: primary.at(-1),
    samples: primary,
    source: primary.at(-1).source || '—',
    spanMinutes: Math.max(1, Math.round((end - start) / 60000)),
    start: new Date(start),
    end: new Date(end),
  };
}

function compactWeatherValue(value) {
  if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(Math.abs(value) >= 10000 ? 0 : 1)}k`;
  return value.toFixed(Math.abs(value) < 10 ? 1 : 0);
}

function weatherPolyline(samples, key, color, label, unit, formatter = compactWeatherValue) {
  const width = 860;
  const height = 140;
  const left = 62;
  const right = 18;
  const top = 16;
  const bottom = 30;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const values = samples.map((sample) => sample[key]);
  let minimum = Math.min(...values);
  let maximum = Math.max(...values);
  if (minimum === maximum) {
    minimum -= 1;
    maximum += 1;
  } else {
    const padding = (maximum - minimum) * 0.12;
    minimum -= padding;
    maximum += padding;
  }
  const start = Date.parse(samples[0].sample_time);
  const end = Date.parse(samples.at(-1).sample_time);
  const points = samples.map((sample) => {
    const x = left + (Date.parse(sample.sample_time) - start) / Math.max(1, end - start) * plotWidth;
    const y = top + (1 - (sample[key] - minimum) / (maximum - minimum)) * plotHeight;
    return [x, y];
  });
  const line = points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const grid = Array.from({ length: 3 }, (_, index) => {
    const y = top + index / 2 * plotHeight;
    const value = maximum - index / 2 * (maximum - minimum);
    return `<line class="mini-grid" x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"></line><text class="chart-axis" x="${left - 10}" y="${y + 3}" text-anchor="end">${formatter(value)}</text>`;
  }).join('');
  const step = Math.max(1, Math.floor(samples.length / 8));
  const dots = points.map(([x, y], index) => ({ x, y, index }))
    .filter(({ index }) => index % step === 0 || index === points.length - 1)
    .map(({ x, y, index }) => {
      const sample = samples[index];
      return `<circle class="mini-dot" cx="${x}" cy="${y}" r="3" fill="${color}"><title>${escapeHTML(formatBeijing(sample.sample_time, true))} · ${sample[key].toFixed(key === 'density_cm3' ? 2 : 1)} ${unit}</title></circle>`;
    }).join('');
  return `<svg class="weather-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHTML(`${label}，${formatBeijing(samples[0].sample_time, true)} 至 ${formatBeijing(samples.at(-1).sample_time, true)}，单位 ${unit}`)}">
    ${grid}
    <path class="mini-line" d="${line}" stroke="${color}"></path>
    ${dots}
    <text class="chart-axis" x="${left}" y="${height - 7}">${escapeHTML(formatBeijing(samples[0].sample_time).slice(5, 16))}</text>
    <text class="chart-axis" x="${width - right}" y="${height - 7}" text-anchor="end">${escapeHTML(formatBeijing(samples.at(-1).sample_time).slice(5, 16))}</text>
  </svg>`;
}

function weatherChart(selection) {
  const series = [
    ['speed_km_s', '#77e4f4', '太阳风速度', 'km/s'],
    ['density_cm3', '#ffc46b', '质子密度', 'cm⁻³'],
    ['temperature_k', '#b6a5ff', '质子温度', 'K'],
  ];
  return `<div class="weather-chart-grid">${series.map(([key, color, label, unit]) => `<article class="weather-chart-card"><div class="weather-chart-title"><span>${label}</span><small>${unit}</small></div><div class="weather-chart-meta">${escapeHTML(formatBeijing(selection.start, true))} — ${escapeHTML(formatBeijing(selection.end, true))} · 北京</div>${weatherPolyline(selection.samples, key, color, label, unit)}</article>`).join('')}</div>`;
}

function renderDailyIndices(data) {
  const records = data.records?.slice(-7) ?? [];
  if (!records.length) return '<div class="panel-card view-empty">每日环境数据暂不可用。</div>';
  const value = (input) => Number.isFinite(input) ? String(input) : '—';
  const source = data.source || '国家空间科学中心空间环境预报中心';
  const rows = records.slice().reverse().map((record) => `<tr><td>${escapeHTML(record.sample_date)}</td><td>${value(record.f107)}</td><td>${value(record.ssn)}</td><td>${value(record.m_flares)}</td><td>${value(record.x_flares)}</td><td>${value(record.ap)}</td></tr>`).join('');
  return `<div class="panel-card indices-panel"><div class="panel-card-heading"><span>每日环境数据</span><small>${escapeHTML(source)}</small></div><div class="indices-scroll"><table class="indices-table"><thead><tr><th>日期</th><th>F10.7</th><th>太阳黑子数</th><th>M 级耀斑</th><th>X 级耀斑</th><th>Ap 指数</th></tr></thead><tbody>${rows}</tbody></table></div><div class="indices-note">日值按来源日期排列；空单元格表示来源尚未发布，不是 0。</div></div>`;
}

export function renderWeather(data, dailyIndices = { records: [] }) {
  const selection = weatherSelection(data.samples);
  if (!selection) return '<div class="view-empty">太阳风快照不可用。请查看数据来源面板中的上游状态。</div>';
  const sample = selection.sample;
  return `<div class="data-view-header"><div><h2>太阳风与日地环境</h2><p>NOAA SWPC 分钟级太阳风 · 空间环境预报中心每日环境数据</p></div><div class="data-stamp">最近采样<strong>${escapeHTML(formatBeijing(sample.sample_time, true))} 北京</strong>快照 ${escapeHTML(formatBeijing(data.generated_at))} 北京</div></div>
    <div class="kpi-grid">
      <div class="kpi cyan"><span class="kpi-label">太阳风速度</span><strong>${sample.speed_km_s.toFixed(1)}</strong><small>km/s</small></div>
      <div class="kpi amber"><span class="kpi-label">质子密度</span><strong>${sample.density_cm3.toFixed(2)}</strong><small>粒子 / cm³</small></div>
      <div class="kpi"><span class="kpi-label">质子温度</span><strong>${(sample.temperature_k / 1000).toFixed(1)}k</strong><small>K</small></div>
      <div class="kpi"><span class="kpi-label">主源</span><strong style="font-size:18px">${escapeHTML(selection.source)}</strong><small>与下方曲线同一来源</small></div>
    </div>
    <div class="panel-card"><div class="panel-card-heading"><span>最近 ${selection.spanMinutes} 分钟变化</span><small>北京时间 · 三图分别使用真实单位</small></div>${weatherChart(selection)}</div>
    ${renderDailyIndices(dailyIndices)}`;
}

function formatDishDistance(distance) {
  return formatDistanceKm(distance).replace('十亿', 'B').replace('百万', 'M').replace('千', 'k');
}

export function renderDSN(data) {
  const connected = data.dishes.filter((dish) => dish.targets.length);
  const activeSignals = data.dishes.flatMap((dish) => dish.signals).filter((signal) => signal.active);
  const targets = new Set(connected.flatMap((dish) => dish.targets.map((target) => target.code))).size;
  const cards = connected.map((dish) => {
    const target = dish.targets[0];
    const signals = dish.signals.filter((signal) => signal.target === target.code);
    return `<article class="dsn-dish"><div class="dsn-id">DSS-${escapeHTML(dish.id)} · ${escapeHTML(dish.location)}</div><h3 class="dsn-target">${escapeHTML(target.name)}</h3><div class="dsn-location">${escapeHTML(target.code)} · ${escapeHTML(dish.activity)}</div><div class="dsn-metrics"><div><span>距离</span><strong>${formatDishDistance(target.distance_km)} km</strong></div><div><span>往返光行时</span><strong>${formatLightTime(target.round_trip_seconds)}</strong></div></div><div class="signal-list">${signals.map((signal) => `<div class="signal ${signal.active ? 'active' : ''}"><i></i>${escapeHTML(signal.band)} 波段 · ${signal.direction === 'up' ? '上行' : signal.direction === 'down' ? '下行' : escapeHTML(signal.direction)}${signal.rate ? ` · ${(signal.rate / 1e6).toFixed(signal.rate >= 1e6 ? 1 : 0)} ${signal.rate >= 1e6 ? 'Mb/s' : 'b/s'}` : ''}</div>`).join('')}</div></article>`;
  }).join('');
  const orbit = `<svg viewBox="0 0 300 220" aria-label="深空网络三个站点分布示意"><ellipse class="orbit-path" cx="150" cy="110" rx="118" ry="48"></ellipse><ellipse class="orbit-path" cx="150" cy="110" rx="118" ry="48" transform="rotate(60 150 110)"></ellipse><ellipse class="orbit-active" cx="150" cy="110" rx="118" ry="48" transform="rotate(-60 150 110)"></ellipse><circle class="dish-point" cx="150" cy="110" r="5"></circle><circle class="dish-point" cx="66" cy="138" r="4"></circle><circle class="dish-point" cx="150" cy="35" r="4"></circle><circle class="dish-point" cx="233" cy="139" r="4"></circle><text x="52" y="163">MADRID</text><text x="127" y="22">GOLDSTONE</text><text x="211" y="164">CANBERRA</text></svg>`;
  return `<div class="data-view-header"><div><h2>深空网络</h2><p>天线、当前目标与链路状态 · 不是航天器轨道或科学遥测</p></div><div class="data-stamp">DSN 采样<strong>${escapeHTML(formatBeijing(data.sample_time, true))} 北京</strong>快照 ${escapeHTML(formatBeijing(data.generated_at))} 北京</div></div>
    <div class="kpi-grid"><div class="kpi cyan"><span class="kpi-label">有目标的站点</span><strong>${connected.length}</strong><small> / ${data.count} 个天线</small></div><div class="kpi"><span class="kpi-label">目标代号</span><strong>${targets}</strong><small>去重后的通信目标</small></div><div class="kpi"><span class="kpi-label">活跃信号</span><strong>${activeSignals.length}</strong><small>上行或下行链路</small></div><div class="kpi amber"><span class="kpi-label">最远目标</span><strong>${formatDishDistance(Math.max(...connected.flatMap((dish) => dish.targets.map((target) => target.distance_km))))}</strong><small>km</small></div></div>
    <div class="dsn-layout"><div class="dsn-grid">${cards || '<div class="view-empty">当前没有可见目标。</div>'}</div><div class="dsn-summary"><div class="summary-orbit">${orbit}</div><div class="summary-list"><div class="summary-row"><span>Goldstone</span><strong>${connected.filter((dish) => dish.location === 'Goldstone').length}</strong></div><div class="summary-row"><span>Madrid</span><strong>${connected.filter((dish) => dish.location === 'Madrid').length}</strong></div><div class="summary-row"><span>Canberra</span><strong>${connected.filter((dish) => dish.location === 'Canberra').length}</strong></div><div class="summary-row"><span>距离来源</span><strong>DSN Now</strong></div></div></div></div>`;
}

function countdown(net) {
  const difference = Date.parse(net) - Date.now();
  if (!Number.isFinite(difference)) return '—';
  if (difference <= 0) return '已到 NET';
  const hours = difference / 3600000;
  if (hours < 1) return `${Math.max(1, Math.round(difference / 60000))} 分钟`;
  if (hours < 48) return `${hours.toFixed(1)} 小时`;
  return `${(hours / 24).toFixed(1)} 天`;
}

export function renderLaunches(data) {
  if (!data.launches.length) return '<div class="view-empty">当前快照没有 NET 在未来且状态有效的发射记录。</div>';
  const cards = data.launches.map((launch) => `<article class="launch-card"><div class="launch-time"><strong>${escapeHTML(formatBeijing(launch.net).slice(5, 16))}</strong><small>${escapeHTML(formatBeijing(launch.net).slice(0, 4))} · 北京</small></div><div class="launch-name"><strong>${escapeHTML(launch.name)}</strong><small>${escapeHTML(launch.mission || launch.rocket || '任务信息待更新')}</small><span class="launch-status"><i></i>${escapeHTML(launch.status)}</span></div><div class="launch-provider"><strong>${escapeHTML(launch.provider_abbrev || launch.provider)}</strong><small>${escapeHTML(launch.rocket)}</small></div><div class="launch-site"><strong>${escapeHTML(launch.pad)}</strong><small data-countdown="${escapeHTML(launch.net)}">${countdown(launch.net)}</small></div></article>`).join('');
  const coverage = Number.isFinite(data.upstream_count) && data.upstream_count > data.launches.length
    ? `<div class="launch-coverage">当前显示 ${data.launches.length} / ${data.upstream_count} 条近期记录；上游返回按时间排序的前一批记录。</div>` : '';
  return `<div class="data-view-header"><div><h2>发射计划</h2><p>仅显示 NET 不早于快照时间且未成功、失败或部分失败的记录</p></div><div class="data-stamp">未来记录<strong>${data.count} 次</strong>快照 ${escapeHTML(formatBeijing(data.generated_at))} 北京</div></div>${coverage}<div class="launch-list">${cards}</div>`;
}

export function updateCountdowns(root) {
  root.querySelectorAll('[data-countdown]').forEach((element) => { element.textContent = countdown(element.dataset.countdown); });
}

export function renderMissionDetail(mission, point, options = {}) {
  if (!mission) return '<div class="detail-empty"><div class="detail-empty-orbit"></div><h2>选择一个目标</h2><p>从目录选择航天器，或直接点击轨道上的标记查看星历、时间和数据口径。</p></div>';
  const isEarthGP = mission.category === 'earth-gp';
  const isEnded = mission.status === 'ended';
  const object = mission.object;
  const radiusAu = point?.radius_au;
  const radiusKm = point?.radius_km ?? (point?.position_km ? Math.hypot(...point.position_km) : Number.isFinite(radiusAu) ? radiusAu * 149597870.7 : null);
  const badge = isEnded ? '任务已结束' : point ? provenanceLabel(point.provenance) : isEarthGP ? 'TLE 轨道推算' : '暂无位置';
  const source = isEarthGP ? 'CelesTrak' : mission.source;
  const dataset = isEarthGP ? `NORAD ${object.NORAD_CAT_ID}` : mission.dataset;
  const positionTime = formatBeijing(point?.sample_time).split(' ');
  const positionZone = positionTime[1] ? `${positionTime[1]} · 北京` : '北京';
  const rows = [
    ['数据源', source],
    ['数据集 / 编号', dataset],
    ['采样时刻 · 北京', formatBeijing(point?.sample_time, true)],
    ['采样时刻 · UTC', formatUTC(point?.sample_time, true)],
    ['坐标系', point?.coordinate_frame ?? '—'],
    ['单位', point?.units ?? (isEarthGP ? 'km, km/s' : '—')],
  ];
  if (object?.EPOCH) rows.push(['轨道根数时刻 · 北京', formatBeijing(object.EPOCH, true)]);
  if (Number.isFinite(object?.INCLINATION)) rows.push(['轨道倾角', `${object.INCLINATION.toFixed(4)}°`]);
  if (Number.isFinite(object?.ECCENTRICITY)) rows.push(['偏心率', object.ECCENTRICITY.toFixed(8)]);
  if (point?.latitude_hgi != null) rows.push(['HGI 纬度', `${point.latitude_hgi.toFixed(4)}°`]);
  if (point?.longitude_hgi != null) rows.push(['HGI 经度', `${point.longitude_hgi.toFixed(4)}°`]);
  if (options.dsn) {
    rows.push(['通信距离', formatDistanceKm(options.dsn.distance_km)]);
    rows.push(['往返光行时', formatLightTime(options.dsn.round_trip_seconds)]);
    rows.push(['地面站', `DSS-${options.dsn.dish.id} · ${options.dsn.dish.location}`]);
  } else if (options.model) {
    rows.push(['地心距离 · 星历推算', formatDistanceKm(options.model.distance_km)]);
    rows.push(['单程光行时 · 推算', formatLightTime(options.model.distance_km / 299792.458)]);
    rows.push(['推算口径', '同一批星历的日心矢量减地球矢量，不是 DSN 天线实测']);
  }
  const warning = mission.warning ? `<div class="detail-section"><h3>数据状态</h3><p style="margin:0;color:#ffc46b;font-size:10px;line-height:1.8">${escapeHTML(mission.warning)}</p></div>` : '';
  const endedNotice = isEnded ? '<div class="detail-section"><h3>任务状态</h3><p style="margin:0;color:#dd8f9d;font-size:10px;line-height:1.8">最后公开预测轨道截至 2026-03-01；最后通信为 2025-12-06。当前位置不再更新。</p></div>' : '';
  return `<div class="detail-hero"><div class="detail-code">${escapeHTML(mission.code)}</div><h2>${escapeHTML(mission.name)}</h2><p>${escapeHTML(mission.agency)}<br>${escapeHTML(mission.description ?? '')}</p><span class="detail-badge ${point?.provenance === 'definitive' ? 'definitive' : ''}"><i></i>${escapeHTML(badge)}</span></div>
    <div class="metric-grid"><div class="metric"><span>${radiusAu != null ? '日心距离' : '轨道半径'}</span><strong>${radiusAu != null ? formatAu(radiusAu) : Number.isFinite(radiusKm) ? formatDistanceKm(radiusKm) : '—'}</strong><small>${radiusAu != null ? 'HGI' : point?.coordinate_frame ?? '—'}</small></div><div class="metric"><span>${isEnded ? '最后轨道时刻' : options.dsn ? '往返光行时' : '位置时刻'}</span><strong>${isEnded || !options.dsn ? positionTime[0] : formatLightTime(options.dsn.round_trip_seconds)}</strong><small>${isEnded ? '历史预测轨道' : options.dsn ? '通信链路' : positionZone}</small></div></div>
    ${endedNotice}${warning}<div class="detail-section"><h3>位置与来源</h3><dl class="data-rows">${rows.map(([label, value]) => `<div class="data-row"><dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd></div>`).join('')}</dl><a class="source-link" href="${sourceURL(source)}" target="_blank" rel="noopener noreferrer">查看官方来源<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9"></path><path d="M18 13v7H4V6h7"></path></svg></a></div>`;
}

export function renderViewOverview(view, state) {
  if (view === 'weather') {
    const sample = latestSample(state.weather);
    return `<div class="detail-hero"><div class="detail-code">NOAA SWPC</div><h2>空间天气</h2><p>太阳风是环境数据，不属于某一艘飞行器的工程遥测。</p></div><div class="detail-section"><h3>当前快照</h3><dl class="data-rows"><div class="data-row"><dt>速度</dt><dd>${sample ? `${sample.speed_km_s.toFixed(1)} km/s` : '—'}</dd></div><div class="data-row"><dt>密度</dt><dd>${sample ? `${sample.density_cm3.toFixed(2)} cm⁻³` : '—'}</dd></div><div class="data-row"><dt>温度</dt><dd>${sample ? `${sample.temperature_k.toFixed(0)} K` : '—'}</dd></div><div class="data-row"><dt>采样 · 北京</dt><dd>${formatBeijing(sample?.sample_time, true)}</dd></div></dl></div>`;
  }
  if (view === 'dsn') {
    const connected = state.dsn.dishes.filter((dish) => dish.targets.length);
    return `<div class="detail-hero"><div class="detail-code">NASA DSN NOW</div><h2>通信链路</h2><p>距离与往返光行时来自天线当前目标，不用于反推精密轨道。</p></div><div class="detail-section"><h3>当前目标</h3><dl class="data-rows">${connected.slice(0, 8).map((dish) => `<div class="data-row"><dt>DSS-${escapeHTML(dish.id)}</dt><dd>${escapeHTML(dish.targets.map((target) => target.code).join(' / '))}</dd></div>`).join('')}</dl></div>`;
  }
  if (view === 'launches') {
    return `<div class="detail-hero"><div class="detail-code">LAUNCH LIBRARY 2</div><h2>发射计划</h2><p>NET 是预计发射时间，可能随任务状态变化。</p></div><div class="detail-section"><h3>筛选口径</h3><dl class="data-rows"><div class="data-row"><dt>时间</dt><dd>NET ≥ 快照时间</dd></div><div class="data-row"><dt>状态</dt><dd>排除成功、失败、部分失败</dd></div><div class="data-row"><dt>记录</dt><dd>${state.launches.count} 次</dd></div></dl></div>`;
  }
  return '<div class="detail-empty"><div class="detail-empty-orbit"></div><h2>选择一个目标</h2><p>从目录选择航天器，或直接点击轨道上的标记查看星历、时间和数据口径。</p></div>';
}
