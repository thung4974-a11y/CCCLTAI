import { formatVNĐ } from '../../utils/format';
import React, { useState, useEffect } from 'react';
import { Card } from '../../components/ui/Card';
import { MetricCard } from '../../components/ui/MetricCard';
import { Badge } from '../../components/ui/Badge';
import { useAuth } from '../../context/AuthContext';
import { toursApi, dashboardApi, teamsApi } from '../../lib/api';
import { useSearchParams } from 'react-router-dom';
import { ScheduleMonthNavigator } from '../../components/ui/ScheduleMonthFilterBar';
import { getInitialFinanceMonth, saveFinanceMonthSession } from '../../utils/financeMonth.util';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';
import { extractVietnamDateOnly } from '../../utils/dateFilter.util';
import { getCommissionPolicy } from '../../constants/policy';
import { calculateScheduleRevenue, getActiveSchedulePax } from '../../utils/bookingPayment';

export default function LeaderRevenue() {
  const { user } = useAuth();
  const isHDV = user?.role === 'lead_hdv';
  const leaderPolicy = !isHDV ? getCommissionPolicy(user?.level) : null;
  const personalRate = leaderPolicy ? leaderPolicy.personalRate : 0;
  const [searchParams, setSearchParams] = useSearchParams();

  const [currentYm, setCurrentYm] = useState<string>(() => getInitialFinanceMonth(searchParams, true));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [tours, setTours] = useState<any[]>([]);
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const updateMonth = (newYm: string) => {
    setCurrentYm(newYm);
    saveFinanceMonthSession(newYm);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (newYm === 'tat-ca') {
        next.set('thang', 'tat-ca');
      } else {
        next.set('thang', newYm);
      }
      return next;
    }, { replace: true });
  };

  const handleToggleAll = () => {
    if (currentYm === 'tat-ca') {
      const vn = getVietnamDateInfo();
      updateMonth(vn.currentYm);
    } else {
      updateMonth('tat-ca');
    }
  };

  const handleResetToday = () => {
    setSelectedDate(null);
    const vn = getVietnamDateInfo();
    updateMonth(vn.currentYm);
  };

  const fetchData = async (targetYm = currentYm) => {
    try {
      setLoading(true);
      const params = targetYm === 'tat-ca' ? { thang: 'tat-ca' } : { thang: targetYm };
      const [toursRes, dashRes, teamsRes] = await Promise.all([
        toursApi.list(params),
        isHDV ? dashboardApi.getLeaderHDVOverview(params) : dashboardApi.getLeaderSaleOverview(params),
        !isHDV ? teamsApi.list(params).catch(() => ({ data: { data: [] } })) : Promise.resolve({ data: { data: [] } }),
      ]);

      const serverTours = toursRes.data?.data;
      if (Array.isArray(serverTours)) {
        const formatD = (dStr: string) => {
          if (!dStr) return '';
          if (dStr.includes('/')) return dStr;
          const parts = dStr.split('-');
          return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dStr;
        };

        const myToursList = serverTours
          .filter((t: any) => {
            if (isHDV) {
              const gIds = Array.isArray(t.guide_ids) ? t.guide_ids : [];
              return (
                t.guide_id === user?.id ||
                gIds.includes(user?.id) ||
                (t.guide_name && user?.full_name && t.guide_name.includes(user.full_name)) ||
                !t.guide_id
              );
            }
            const custs = Array.isArray(t.custs) ? t.custs : [];
            const myBreakdown = (t.sale_breakdown || []).find((b: any) => b.userId === user?.id);
            const hasMyCommission = myBreakdown && myBreakdown.totalCommission > 0;
            return custs.some((c: any) => c.creator_id === user?.id) || hasMyCommission || custs.length > 0;
          })
          .map((t: any) => {
            const custs = Array.isArray(t.custs) ? t.custs : [];
            const slotPayContext = {
              base_price: t.base_price,
              combo_price: t.combo_price,
              medal_price: t.medal_price,
            };

            let tourPax = 0;
            let tourRev = 0;
            let tourRemainingRev = 0;
            let commAmount = 0;

            if (isHDV) {
              tourPax = t.booked_pax !== undefined && t.booked_pax !== null ? Number(t.booked_pax) : 0;
              tourRev = t.paid_revenue !== undefined && t.paid_revenue !== null
                ? Number(t.paid_revenue)
                : (t.revenue !== undefined && t.revenue !== null ? Number(t.revenue) : 0);
              tourRemainingRev = Number(t.remaining_revenue) || 0;
              commAmount = Number(t.cost_guide || 0);
            } else {
              // Leader Sale: custs is already scoped by backend filterScheduleCustomers to allowedCreatorIds (team members + leader)
              const schedRev = calculateScheduleRevenue(custs, slotPayContext);
              tourPax = schedRev.bookedPax;
              tourRev = schedRev.paidRevenue;
              tourRemainingRev = schedRev.remainingRevenue;
              const myBreakdown = (t.sale_breakdown || []).find((b: any) => b.userId === user?.id);
              commAmount = myBreakdown ? Number(myBreakdown.totalCommission || 0) : 0;
            }

            const isDone = t.status === 'completed' || t.status === 'done' || t.is_done;

            return {
              id: t.schedule_id || t.id,
              name: t.name,
              icon: t.icon || '⛰️',
              loc: t.location || 'Miền Bắc',
              date: formatD(t.start_date),
              start_date: t.start_date || '',
              pax: tourPax,
              myRev: tourRev,
              remainingRev: tourRemainingRev,
              commAmount: commAmount,
              status: isDone ? 'done' : 'upcoming',
            };
          });

        setTours(myToursList);

        // Populate team members breakdown
        let loadedTeamMembers = false;
        if (!isHDV && Array.isArray(teamsRes.data?.data)) {
          const teamList = teamsRes.data.data;
          const myTeam = teamList.find((tm: any) => tm.leader_id === user?.id || tm.id === user?.team_id);
          if (myTeam) {
            try {
              const membersRes = await teamsApi.getMembers(myTeam.id, params);
              if (Array.isArray(membersRes.data?.data)) {
                const members = membersRes.data.data.map((m: any) => ({
                  name: m.full_name || m.name,
                  av: (m.full_name || m.name || 'NV').trim().split(' ').map((w: string) => w[0]).slice(-2).join('').toUpperCase(),
                  deals: m.deals || 0,
                  estRev: formatVNĐ(m.paid_revenue ?? m.revenue ?? 0),
                  comm: formatVNĐ(m.commission_amount ?? m.commission_personal ?? 0),
                }));
                setTeamMembers(members);
                loadedTeamMembers = true;
              }
            } catch (err) {
              console.warn('Error fetching team members:', err);
            }
          }
        }

        if (!loadedTeamMembers && dashRes.data?.data?.individualLeaderboard) {
          const ranks = dashRes.data.data.individualLeaderboard.map((r: any) => ({
            name: r.name,
            av: r.name.replace(' (Bạn)', '').trim().split(' ').map((w: string) => w[0]).slice(-2).join('').toUpperCase(),
            deals: r.deals || 0,
            estRev: formatVNĐ(r.revenue || 0),
            comm: `${formatVNĐ(r.commission || 0)}${r.commRatePercent ? ` (${r.commRatePercent})` : ''}`,
          }));
          setTeamMembers(ranks);
        }
      }
    } catch (e) {
      console.warn('Leader revenue fetch error:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData(currentYm);
  }, [user, currentYm]);

  const monthTours = React.useMemo(() => {
    if (currentYm === 'tat-ca') return tours;
    return tours.filter((t) => {
      const ymd = extractVietnamDateOnly(t.start_date || t.date);
      return ymd && ymd.substring(0, 7) === currentYm;
    });
  }, [tours, currentYm]);

  const totalMyRev = monthTours.reduce((sum, t) => sum + t.myRev, 0);
  const totalComm = monthTours.reduce((sum, t) => sum + t.commAmount, 0);
  const doneCount = monthTours.filter((t) => t.status === 'done').length;

  return (
    <div className="space-y-[18px]">
      <div className="mb-[22px]">
        <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
          Doanh thu Tour & Đội Nhóm
        </h1>
      </div>

      <ScheduleMonthNavigator
        currentYm={currentYm}
        onChangeMonth={updateMonth}
        selectedDate={selectedDate}
        onSelectDate={(d) => setSelectedDate(d)}
        onResetToday={handleResetToday}
        onToggleAll={handleToggleAll}
        showAllButton={true}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-[10px]">
        <MetricCard
          label={isHDV ? "Tổng doanh thu của tôi" : "Doanh thu đội nhóm"}
          value={formatVNĐ(totalMyRev)}
          variant="green"
        />
        <MetricCard
          label="Hoa hồng cá nhân"
          value={formatVNĐ(totalComm)}
          variant="amber"
        />
        <MetricCard
          label="Số tour phụ trách"
          value={monthTours.length.toString()}
          subtext={`${doneCount} hoàn thành`}
          variant="blue"
        />
      </div>

      {/* MY TOURS TABLE */}
      <Card title={isHDV ? "Tour của tôi" : "Tour của đội"}>
        {tours.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#8f8f8a]">
            Chưa có tour phụ trách nào.
          </div>
        ) : (
          <table className="w-full text-left text-[13px] border-collapse">
            <thead>
              <tr className="border-b border-[#e4e3de]">
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Tour</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Ngày</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">
                  {isHDV ? 'Khách dẫn' : 'Khách chốt'}
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">
                  {isHDV ? 'DT tour (tôi)' : 'DT tour (đội)'}
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">
                  {isHDV ? 'Phụ cấp tour' : 'Hoa hồng cá nhân'}
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4e3de]">
              {monthTours.map((t) => (
                <tr key={t.id} className="hover:bg-[#fafaf7]">
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-[7px]">
                      <span className="text-[16px]">{t.icon}</span>
                      <div>
                        <div className="font-medium text-[#18181a]">{t.name}</div>
                        <div className="text-[11px] text-[#8f8f8a]">{t.loc}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-3">{t.date}</td>
                  <td className="py-2.5 px-3 font-semibold text-[#18181a]">{t.pax} người</td>
                  <td className="py-2.5 px-3 font-medium">
                    <div>{formatVNĐ(t.myRev)}</div>
                    {t.remainingRev > 0 && (
                      <div className="text-[10.5px] text-[#DC2626]">
                        Còn thu: {formatVNĐ(t.remainingRev)}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-[#166a45]">
                    {formatVNĐ(t.commAmount)}
                  </td>
                  <td className="py-2.5 px-3">
                    <Badge variant={t.status === 'done' ? 'green' : 'blue'}>
                      {t.status === 'done' ? 'Đã xong' : 'Sắp tới'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* TEAM REVENUE OVERVIEW */}
      {teamMembers.length > 0 && (
        <Card title="Doanh thu đội nhóm">
          <table className="w-full text-left text-[13px] border-collapse">
            <thead>
              <tr className="border-b border-[#e4e3de]">
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Thành viên</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Số Đơn</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Doanh Thu</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">HH cá nhân</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4e3de]">
              {teamMembers.map((m, idx) => (
                <tr key={idx} className="hover:bg-[#fafaf7]">
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-[7px]">
                      <div className="w-[24px] h-[24px] rounded-full bg-[#e6f4ee] text-[#166a45] text-[9px] font-bold flex items-center justify-center shrink-0">
                        {m.av}
                      </div>
                      <span className="font-medium text-[#18181a]">{m.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3">{m.deals} đơn</td>
                  <td className="py-2.5 px-3 font-semibold text-[#18181a]">{m.estRev}</td>
                  <td className="py-2.5 px-3 font-semibold text-[#166a45]">{m.comm}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
