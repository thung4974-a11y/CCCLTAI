const COLORS: Record<string, string> = {
 open: "bg-blue-100 text-blue-700",
 draft: "bg-slate-100 text-slate-600",
 running: "bg-amber-100 text-amber-700",
 done: "bg-emerald-100 text-emerald-700",
 cancelled: "bg-red-100 text-red-700",
 paid: "bg-emerald-100 text-emerald-700",
 deposit: "bg-amber-100 text-amber-700",
 unpaid: "bg-red-100 text-red-700",
 pending: "bg-amber-100 text-amber-700",
 approved: "bg-emerald-100 text-emerald-700",
 rejected: "bg-red-100 text-red-700",
};

export default function StatusBadge({ value }: { value: string }) {
 const cls = COLORS[value] || "bg-slate-100 text-slate-600";
 return (
 <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${cls}`}>
 {value}
 </span>
 );
}
