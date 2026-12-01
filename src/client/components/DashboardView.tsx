import { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Pencil, Plus, TrendingDown, TrendingUp } from 'lucide-react';
import type { DashboardData, Snapshot } from '../../shared/types';
import { LIABILITY_CATEGORY } from '../../shared/types';
import { EChart } from './EChart';
import { formatMoney, formatShortAxis, formatWan } from '../format';

const INK = '#16211f';
const INK_SOFT = '#4e5d57';
const INK_FAINT = '#7d8b84';
const RULE = '#c6d1c8';
const RULE_SOFT = '#dde4dd';
const CELADON = '#3f6f5f';
const CELADON_DEEP = '#2c5245';
const CINNABAR = '#b03a2e';
const BRASS = '#8a6a2c';

interface CompareRow {
  name: string;
  value: number;
  color: string;
}

/** 两分类横向条形对比图（金额均为正数展示） */
function buildCompareOption(rows: CompareRow[], masked: boolean): EChartsOption {
  return {
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: unknown) => {
        const item = (Array.isArray(params) ? params[0] : params) as { dataIndex: number };
        const row = rows[item.dataIndex];
        if (!row) return '';
        return `<div style="font-weight:600;margin-bottom:4px">${row.name}</div>
          <div>金额：<b>${formatMoney(row.value, masked)}</b></div>`;
      },
    },
    grid: { left: 8, right: 92, top: 8, bottom: 8, containLabel: true },
    xAxis: {
      type: 'value',
      axisLabel: {
        color: INK_SOFT,
        fontSize: 11,
        formatter: (v: number) => (masked ? '***' : formatShortAxis(v)),
      },
      splitLine: { lineStyle: { color: RULE_SOFT } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: rows.map((r) => r.name),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: INK, fontSize: 12, fontWeight: 500 },
    },
    series: [
      {
        type: 'bar',
        barMaxWidth: 24,
        data: rows.map((r) => ({
          value: masked ? 0 : r.value,
          itemStyle: { color: r.color, borderRadius: [0, 6, 6, 0] },
        })),
        label: {
          show: true,
          position: 'right',
          color: INK_SOFT,
          fontSize: 11,
          formatter: (params: unknown) => {
            const p = params as { dataIndex: number };
            const row = rows[p.dataIndex];
            return row ? formatWan(row.value, masked) : '';
          },
        },
      },
    ],
  };
}

interface DashboardViewProps {
  data: DashboardData;
  masked: boolean;
  onAddNew: () => void;
  onEditSnapshot: (snapshot: Snapshot) => void;
}

export function DashboardView({ data, masked, onAddNew, onEditSnapshot }: DashboardViewProps) {
  const [showMemberLines, setShowMemberLines] = useState(true);
  const [accountChartMode, setAccountChartMode] = useState<'byMember' | 'combined'>('byMember');

  const remainingToTarget = Math.max(0, data.settings.targetAmount - data.familyTotal);

  // 各账户在最新快照中的家庭合计，用于横向对比图
  const chartAccounts = useMemo(() => {
    const active = data.accounts.filter((acc) =>
      data.latestSnapshots.some((s) => (s.items[acc.id] ?? 0) !== 0),
    );
    return active.length > 0 ? active : data.accounts;
  }, [data.accounts, data.latestSnapshots]);
  const accountChartHeight = Math.max(240, chartAccounts.length * 34 + 56);

  // 按账户分类汇总最新快照，用于资产负债与公积金/现金结构图
  const categoryTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const acc of data.accounts) {
      const total = data.latestSnapshots.reduce((sum, s) => sum + (s.items[acc.id] ?? 0), 0);
      map.set(acc.category, (map.get(acc.category) ?? 0) + total);
    }
    return map;
  }, [data.accounts, data.latestSnapshots]);

  const assetTotal = useMemo(() => {
    let sum = 0;
    for (const [category, total] of categoryTotals) {
      if (category !== LIABILITY_CATEGORY) sum += total;
    }
    return sum;
  }, [categoryTotals]);
  const liabilityTotal = Math.abs(categoryTotals.get(LIABILITY_CATEGORY) ?? 0);
  const providentFundTotal = categoryTotals.get('公积金') ?? 0;
  const cashTotal = assetTotal - providentFundTotal;

  const balanceOption = useMemo<EChartsOption>(
    () =>
      buildCompareOption(
        [
          { name: '资产', value: assetTotal, color: CELADON },
          { name: '负债', value: liabilityTotal, color: CINNABAR },
        ],
        masked,
      ),
    [assetTotal, liabilityTotal, masked],
  );

  const liquidityOption = useMemo<EChartsOption>(
    () =>
      buildCompareOption(
        [
          { name: '公积金', value: providentFundTotal, color: CELADON_DEEP },
          { name: '现金', value: cashTotal, color: BRASS },
        ],
        masked,
      ),
    [providentFundTotal, cashTotal, masked],
  );

  const memberBarOption = useMemo<EChartsOption>(() => {
    const names = data.memberSummaries.map((s) => s.member.name);
    const values = data.memberSummaries.map((s) => ({
      value: masked ? 0 : s.totalAmount,
      itemStyle: { color: s.member.color, borderRadius: [0, 8, 8, 0] },
    }));
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const item = list[0] as { name: string; dataIndex: number };
          const summary = data.memberSummaries[item.dataIndex];
          if (!summary) return '';
          return `<div style="font-weight:600;margin-bottom:4px">${summary.member.name}</div>
            <div>最新资产：<b>${formatMoney(summary.totalAmount, masked)}</b></div>
            <div>占比：${masked ? '**%' : `${summary.ratio.toFixed(1)}%`}</div>`;
        },
      },
      grid: { left: 56, right: 86, top: 14, bottom: 20 },
      xAxis: {
        type: 'value',
        axisLabel: {
          color: INK_SOFT,
          fontSize: 11,
          formatter: (v: number) => (masked ? '***' : formatShortAxis(v)),
        },
        splitLine: { lineStyle: { color: RULE_SOFT } },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: names,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: INK, fontSize: 13, fontWeight: 500 },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 28,
          data: values,
          label: {
            show: true,
            position: 'right',
            color: INK,
            fontSize: 12,
            formatter: (params: unknown) => {
              const p = params as { dataIndex: number };
              const s = data.memberSummaries[p.dataIndex];
              return s ? formatWan(s.totalAmount, masked) : '';
            },
          },
        },
      ],
    };
  }, [data.memberSummaries, masked]);

  const trendOption = useMemo<EChartsOption>(() => {
    const dates = data.trend.map((t) => t.date);
    const series: NonNullable<EChartsOption['series']> = [
      {
        name: '家庭总资产',
        type: 'line',
        smooth: true,
        symbolSize: 7,
        lineStyle: { width: 3, color: CELADON },
        itemStyle: { color: CELADON },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: 'rgba(63,111,95,0.18)' },
              { offset: 1, color: 'rgba(63,111,95,0.01)' },
            ],
          },
        },
        data: data.trend.map((t) => (masked ? 0 : t.total)),
      },
    ];

    if (showMemberLines) {
      for (const m of data.members) {
        series.push({
          name: m.name,
          type: 'line',
          smooth: true,
          symbolSize: 5,
          lineStyle: { width: 2, type: 'dashed', color: m.color },
          itemStyle: { color: m.color },
          data: data.trend.map((t) => (masked ? 0 : t.byMember[m.id] ?? 0)),
        });
      }
    }

    const initialStart =
      data.trend.length > 6 ? ((data.trend.length - 6) / data.trend.length) * 100 : 0;

    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params];
          if (items.length === 0) return '';
          const first = items[0] as { dataIndex: number; axisValue?: string };
          const pt =
            data.trend.find((t) => t.date === first.axisValue) ?? data.trend[first.dataIndex];
          if (!pt) return '';
          const rows = [
            `<div style="font-weight:600;margin-bottom:6px">${pt.date}</div>`,
            `<div style="display:flex;justify-content:space-between;gap:16px"><span>家庭总资产</span><b>${formatMoney(pt.total, masked)}</b></div>`,
          ];
          for (const m of data.members) {
            const val = pt.byMember[m.id] ?? 0;
            rows.push(
              `<div style="display:flex;justify-content:space-between;gap:16px;color:${INK_SOFT}"><span>${m.name}</span><span>${formatMoney(val, masked)}</span></div>`,
            );
          }
          return rows.join('');
        },
      },
      legend: { top: 0, right: 0, textStyle: { color: INK_SOFT, fontSize: 12 } },
      grid: { left: 54, right: 20, top: 36, bottom: 56 },
      dataZoom: [
        {
          type: 'inside',
          start: initialStart,
          end: 100,
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
        },
        {
          type: 'slider',
          start: initialStart,
          end: 100,
          height: 16,
          bottom: 4,
          borderColor: RULE,
          backgroundColor: 'transparent',
          fillerColor: 'rgba(63,111,95,0.12)',
          handleSize: '90%',
          handleStyle: { color: CELADON },
          textStyle: { color: INK_FAINT, fontSize: 10 },
          dataBackground: {
            lineStyle: { color: RULE },
            areaStyle: { color: 'rgba(63,111,95,0.08)' },
          },
        },
      ],
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: dates,
        axisLabel: { color: INK_SOFT, fontSize: 11 },
        axisLine: { lineStyle: { color: RULE } },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          color: INK_SOFT,
          fontSize: 11,
          formatter: (v: number) => (masked ? '***' : formatShortAxis(v)),
        },
        splitLine: { lineStyle: { color: RULE_SOFT } },
      },
      series,
    };
  }, [data.trend, data.members, showMemberLines, masked]);

  const accountCompareOption = useMemo<EChartsOption>(() => {
    const rows = chartAccounts
      .map((acc) => ({
        acc,
        total: data.latestSnapshots.reduce((sum, s) => sum + (s.items[acc.id] ?? 0), 0),
      }))
      .sort((a, b) => b.total - a.total);

    if (accountChartMode === 'combined') {
      return {
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          formatter: (params: unknown) => {
            const item = (Array.isArray(params) ? params[0] : params) as { dataIndex: number };
            const row = rows[item.dataIndex];
            if (!row) return '';
            return `<div style="font-weight:600;margin-bottom:4px">${row.acc.name}</div>
              <div>家庭合计：<b>${formatMoney(row.total, masked)}</b></div>`;
          },
        },
        grid: { left: 8, right: 24, top: 8, bottom: 8, containLabel: true },
        xAxis: {
          type: 'value',
          axisLabel: {
            color: INK_SOFT,
            fontSize: 11,
            formatter: (v: number) => (masked ? '***' : formatShortAxis(v)),
          },
          splitLine: { lineStyle: { color: RULE_SOFT } },
        },
        yAxis: {
          type: 'category',
          inverse: true,
          data: rows.map((r) => r.acc.name),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: INK, fontSize: 12, width: 88, overflow: 'truncate' },
        },
        series: [
          {
            type: 'bar',
            barMaxWidth: 22,
            data: rows.map((r) => ({
              value: masked ? 0 : r.total,
              itemStyle: {
                color: r.total < 0 ? CINNABAR : CELADON,
                borderRadius: r.total >= 0 ? [0, 6, 6, 0] : [6, 0, 0, 6],
              },
            })),
          },
        ],
      };
    }

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown) => {
          const item = (Array.isArray(params) ? params[0] : params) as { dataIndex: number };
          const row = rows[item.dataIndex];
          if (!row) return '';
          const lines = [`<div style="font-weight:600;margin-bottom:6px">${row.acc.name}</div>`];
          let sum = 0;
          for (const summary of data.memberSummaries) {
            const amt = summary.latestSnapshot?.items[row.acc.id] ?? 0;
            sum += amt;
            if (amt !== 0) {
              lines.push(
                `<div style="display:flex;justify-content:space-between;gap:16px"><span>${summary.member.name}</span><span>${formatMoney(amt, masked)}</span></div>`,
              );
            }
          }
          lines.push(
            `<div style="border-top:1px solid ${RULE};margin-top:4px;padding-top:4px;display:flex;justify-content:space-between;gap:16px"><span>合计</span><b>${formatMoney(sum, masked)}</b></div>`,
          );
          return lines.join('');
        },
      },
      legend: { top: 0, right: 0, textStyle: { color: INK_SOFT, fontSize: 12 } },
      grid: { left: 8, right: 24, top: 30, bottom: 8, containLabel: true },
      xAxis: {
        type: 'value',
        axisLabel: {
          color: INK_SOFT,
          fontSize: 11,
          formatter: (v: number) => (masked ? '***' : formatShortAxis(v)),
        },
        splitLine: { lineStyle: { color: RULE_SOFT } },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: rows.map((r) => r.acc.name),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: INK, fontSize: 12, width: 88, overflow: 'truncate' },
      },
      series: data.memberSummaries.map((s) => ({
        name: s.member.name,
        type: 'bar',
        stack: 'total',
        barMaxWidth: 22,
        itemStyle: { color: s.member.color },
        data: rows.map((r) => (masked ? 0 : s.latestSnapshot?.items[r.acc.id] ?? 0)),
      })),
    };
  }, [chartAccounts, data.latestSnapshots, data.memberSummaries, accountChartMode, masked]);

  return (
    <div className="space-y-4">
      {/* 账本总览 */}
      <section className="sheet reveal overflow-hidden">
        <div className="grid lg:grid-cols-12">
          <div className="p-6 sm:p-8 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-sans text-xs font-medium text-ink-soft">家庭净资产</h2>
              {data.latestUpdateDate && (
                <span className="text-xs text-ink-faint">最近记录 {data.latestUpdateDate}</span>
              )}
            </div>

            <div className="mt-4 font-display text-[42px] leading-none tracking-tight text-ink tabular-nums sm:text-6xl">
              {formatMoney(data.familyTotal, masked)}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-ink-soft">
              <span className="tabular-nums">
                约 <b className="font-display text-base text-ink">{formatWan(data.familyTotal, masked)}</b>
              </span>
              {data.deltaAmount !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-xs font-medium tabular-nums ${
                    data.deltaAmount >= 0 ? 'text-celadon-deep' : 'text-cinnabar'
                  }`}
                >
                  {data.deltaAmount >= 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : (
                    <TrendingDown className="h-3.5 w-3.5" />
                  )}
                  较上期 {data.deltaAmount >= 0 ? '+' : ''}
                  {formatMoney(data.deltaAmount, masked)}
                  {data.deltaPercent !== null && !masked && (
                    <span className="text-ink-faint">
                      （{data.deltaPercent >= 0 ? '+' : ''}{data.deltaPercent.toFixed(2)}%）
                    </span>
                  )}
                </span>
              )}
            </div>

            <div className="mt-7 grid grid-cols-2 gap-y-5 border-t border-rule pt-5 sm:grid-cols-3">
              {data.memberSummaries.map((s) => (
                <div key={s.member.id} className="border-l border-rule pl-4 first:border-l-0 first:pl-0">
                  <div className="flex items-center gap-1.5 text-xs text-ink-soft">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: s.member.color }} />
                    <span>{s.member.name}</span>
                    <span className="ml-auto text-ink-faint tabular-nums">
                      {masked ? '**%' : `${s.ratio.toFixed(1)}%`}
                    </span>
                  </div>
                  <div className="mt-1 font-display text-lg text-ink tabular-nums">
                    {formatWan(s.totalAmount, masked)}
                  </div>
                </div>
              ))}
              <button
                onClick={onAddNew}
                className="col-span-2 flex items-center gap-1.5 justify-self-end self-end pb-1 text-sm font-medium text-celadon-deep transition-colors hover:text-ink cursor-pointer sm:col-span-1"
              >
                <Plus className="h-4 w-4" />
                记一笔
              </button>
            </div>
          </div>

          <div className="flex flex-col justify-center border-t border-rule p-6 sm:p-8 lg:col-span-5 lg:border-l lg:border-t-0">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-ink-soft">目标完成</span>
              <span className="text-ink-faint tabular-nums">
                目标 {formatWan(data.settings.targetAmount, masked)}
              </span>
            </div>
            <div className="mt-4 flex items-end justify-between gap-4">
              <div className="font-display text-4xl leading-none text-ink tabular-nums sm:text-5xl">
                {masked ? '**%' : `${data.progressPercent.toFixed(1)}%`}
              </div>
              <div className="pb-1 text-right text-xs text-ink-soft">
                还差{' '}
                <span className="font-display text-base text-ink">
                  {formatWan(remainingToTarget, masked)}
                </span>
              </div>
            </div>
            <div className="mt-5">
              <div className="relative h-2 w-full overflow-hidden bg-rule-soft">
                <div
                  className="absolute inset-y-0 left-0 bg-celadon"
                  style={{
                    width: `${Math.min(100, Math.max(0, data.progressPercent))}%`,
                  }}
                />
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-ink-faint tabular-nums">
                <span>0</span>
                <span>{formatWan(data.settings.targetAmount, masked)}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 资产结构 */}
      <section className="sheet overflow-hidden">
        <div className="grid divide-y divide-rule sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <div className="p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-base text-ink">资产与负债</h2>
              <span className="text-xs text-ink-faint tabular-nums">
                净资产 {formatWan(data.familyTotal, masked)}
              </span>
            </div>
            <EChart option={balanceOption} height={128} />
          </div>
          <div className="p-5 sm:p-6">
            <h2 className="text-base text-ink">公积金与现金</h2>
            <p className="mt-0.5 text-xs text-ink-faint">现金 = 除公积金外的其他资产（不含负债）</p>
            <EChart option={liquidityOption} height={128} />
          </div>
        </div>
      </section>

      {/* 趋势与成员 */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="sheet p-5 sm:p-6 lg:col-span-8">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-base text-ink">家庭总资产变化趋势</h2>
              <p className="mt-0.5 text-xs text-ink-faint">
                按日期补齐每位成员最近一次快照，可缩放或拖动横轴
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-ink-soft cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showMemberLines}
                onChange={(e) => setShowMemberLines(e.target.checked)}
                className="h-3.5 w-3.5 accent-celadon"
              />
              成员曲线
            </label>
          </div>
          <EChart option={trendOption} height={300} />
        </section>

        <section className="sheet p-5 sm:p-6 lg:col-span-4">
          <h2 className="text-base text-ink">成员分布</h2>
          <p className="mt-0.5 text-xs text-ink-faint">各成员最新快照净资产</p>
          <EChart option={memberBarOption} height={300} />
        </section>
      </div>

      {/* 账户对比 */}
      <section className="sheet p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base text-ink">各账户金额对比</h2>
            <p className="mt-0.5 text-xs text-ink-faint">横向排列，账户较多时也能看清</p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <button
              onClick={() => setAccountChartMode('byMember')}
              className={`pb-1 transition-colors cursor-pointer ${
                accountChartMode === 'byMember'
                  ? 'border-b-2 border-celadon font-medium text-ink'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              按成员
            </button>
            <button
              onClick={() => setAccountChartMode('combined')}
              className={`pb-1 transition-colors cursor-pointer ${
                accountChartMode === 'combined'
                  ? 'border-b-2 border-celadon font-medium text-ink'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              家庭合计
            </button>
          </div>
        </div>
        <EChart option={accountCompareOption} height={accountChartHeight} />
      </section>

      {/* 明细 */}
      <section className="sheet p-5 sm:p-6">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="text-base text-ink">最新明细</h2>
            <p className="mt-0.5 text-xs text-ink-faint">每个成员最新一次快照的各账户余额</p>
          </div>
        </div>

        {data.latestSnapshots.length === 0 ? (
          <p className="py-12 text-center text-sm text-ink-faint">
            暂无记录，点上方「记一笔」开始。
          </p>
        ) : (
          <div className="-mx-5 mt-3 scroll-thin overflow-x-auto px-5 sm:-mx-6 sm:px-6">
            <table className="w-full min-w-[680px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-rule text-xs text-ink-soft">
                  <th className="py-2.5 pr-3 text-left font-medium">成员</th>
                  <th className="px-3 py-2.5 text-left font-medium">记录日期</th>
                  <th className="px-3 py-2.5 text-right font-medium">最新总资产</th>
                  {data.accounts.map((acc) => (
                    <th key={acc.id} className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">
                      {acc.name}
                    </th>
                  ))}
                  <th className="py-2.5 pl-3 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule-soft tabular-nums">
                {data.latestSnapshots.map((snap) => (
                  <tr key={snap.id} className="transition-colors hover:bg-celadon-mist/30">
                    <td className="whitespace-nowrap py-3 pr-3 font-medium text-ink">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: snap.memberColor }}
                        />
                        {snap.memberName}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-ink-soft">{snap.snapshotDate}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-display text-base text-ink">
                      {formatMoney(snap.totalAmount, masked)}
                    </td>
                    {data.accounts.map((acc) => {
                      const val = snap.items[acc.id];
                      return (
                        <td key={acc.id} className="whitespace-nowrap px-2.5 py-3 text-right text-ink-soft">
                          {val ? formatMoney(val, masked) : <span className="text-ink-faint">—</span>}
                        </td>
                      );
                    })}
                    <td className="whitespace-nowrap py-3 pl-3 text-right">
                      <button
                        onClick={() => onEditSnapshot(snap)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-celadon-deep hover:text-ink cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        编辑
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
