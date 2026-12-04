'use client';

// Recharts is large (~350 KB), so this chart lives in its own file and the
// dashboard loads it with next/dynamic after the rest of the page is up.
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';

function TrendTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white rounded-lg border border-slate-200 shadow-lg px-4 py-3 min-w-[180px]">
      <p className="text-sm font-semibold text-slate-500 border-b border-slate-100 pb-2 mb-2">{label}</p>
      <div className="space-y-1.5">
        {payload.map((p: any) => (
          <div key={p.dataKey} className="flex items-center justify-between gap-4 text-sm">
            <span className="flex items-center gap-2 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
              {p.name}:
            </span>
            <span className="font-bold text-slate-900">{p.value.toLocaleString('en-IN')}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function MonthlyTrendChart({
  data,
  ticks,
}: {
  data: { month: string; schools: number; schoolStudents: number; appUsers: number }[];
  ticks: number[];
}) {
  return (
    <ResponsiveContainer width="100%" height={340}>
      <LineChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#eef0f3" />
        <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#898781' }} axisLine={{ stroke: '#d9dce1' }} tickLine={false} />
        <YAxis tick={{ fontSize: 12, fill: '#898781' }} axisLine={false} tickLine={false} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} />
        <Tooltip content={<TrendTooltip />} />
        <Legend wrapperStyle={{ fontSize: 13, paddingTop: 12 }} iconType="circle" />
        <Line type="monotone" dataKey="schools" name="Schools" stroke="#2a78d6" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
        <Line type="monotone" dataKey="schoolStudents" name="School Students" stroke="#1baf7a" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
        <Line type="monotone" dataKey="appUsers" name="App Users" stroke="#eb6834" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
