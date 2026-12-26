import React, { useState, useEffect } from 'react';
import { formatVNĐ } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { MetricCard } from '../../components/ui/MetricCard';
import { Badge } from '../../components/ui/Badge';
import { useAuth } from '../../context/AuthContext';
import { toursApi } from '../../lib/api';
import { useSearchParams } from 'react-router-dom';
import { ScheduleMonthNavigator } from '../../components/ui/ScheduleMonthFilterBar';
import { getInitialFinanceMonth, saveFinanceMonthSession } from '../../utils/financeMonth.util';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';
import { extractVietnamDateOnly } from '../../utils/dateFilter.util';

export default function HDVRevenue() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [currentYm, setCurrentYm] = useState<string>(() => getInitialFinanceMonth(searchParams, true));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [tours, setTours] = useState<any[]>([]);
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

  const fetchTours = async () => {
    try {
      setLoading(true);
      const res = await toursApi.list();
      const serverTours = res.data?.data;
      if (Array.isArray(serverTours)) {
        const formatD = (dStr: string) => {
          if (!dStr) return '';
          if (dStr.includes('/')) return dStr;
          const parts = dStr.split('-');
          return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dStr;
        };

        const perTour = user?.role === 'lead_hdv' ? 350000 : (user?.level && user.level.includes('Senior')) ? 300000 : 250000;

        const myAssignedTours = serverTours
          .filter((t: any) => {
            const gIds = Array.isArray(t.guide_ids) ? t.guide_ids : [];
            return (
              t.guide_id === user?.id ||
              gIds.includes(user?.id) ||
              (t.guide_name && user?.full_name && t.guide_name.includes(user.full_name))
            );
          })
          .map((t: any) => {
            const isDone = t.status === 'completed' || t.status === 'done';
            const allowance = perTour;
            const bonus = isDone ? 100000 : 0;
            return {
              id: t.id,
              name: t.name,
              icon: t.icon || '',
              loc: t.location || 'Hà Giang',
              date: formatD(t.start_date),
              start_date: t.start_date || '',
              pax: t.booked_pax || 0,
              allowance: allowance.toLocaleString('vi-VN') + 'đ',
              bonus: bonus.toLocaleString('vi-VN') + 'đ',
              total: (allowance + bonus).toLocaleString('vi-VN') + 'đ',
              status: isDone ? 'done' : 'upcoming',
              rawAllowance: allowance,
              rawBonus: bonus,
            };
          });
        setTours(myAssignedTours);
      }
    } catch (e) {
      console.warn('HDV revenue tours fetch error:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTours();
  }, [user]);

  const monthTours = React.useMemo(() => {
    if (currentYm === 'tat-ca') return tours;
    return tours.filter((t) => {
      const ymd = extractVietnamDateOnly(t.start_date || t.date);
      return ymd && ymd.substring(0, 7) === currentYm;
    });
  }, [tours, currentYm]);

  const totalPax = monthTours.reduce((sum, t) => sum + t.pax, 0);
  const doneToursCount = monthTours.filter((t) => t.status === 'done').length;
  const totalBonus = monthTours.reduce((sum, t) => sum + t.rawAllowance + t.rawBonus, 0);

  return (
    <div className="space-y-[18px]">
      <div className="mb-[22px]">
        <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
          Phụ cấp & Thưởng Tour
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
          label="Tổng phụ cấp & thưởng"
          value={formatVNĐ(totalBonus)}
          variant="green"
        />
        <MetricCard
          label="Tour đã dẫn hoàn thành"
          value={`${doneToursCount} tour`}
          variant="amber"
        />
        <MetricCard
          label="Tổng số khách hướng dẫn"
          value={`${totalPax} khách`}
          variant="blue"
        />
      </div>

      <Card title="Danh sách tour dẫn đoàn">
        {tours.length === 0 ? (
          <div className="text-center py-8 text-[#8f8f8a] text-xs">
            Chưa có tour nào được phân công.
          </div>
        ) : (
          <table className="w-full text-left text-[13px] border-collapse">
            <thead>
              <tr className="border-b border-[#e4e3de]">
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Tour</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Ngày</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Khách dẫn</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Phụ cấp tour</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Thưởng tour</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Tổng nhận</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4e3de]">
              {monthTours.map((t) => (
                <tr key={t.id} className="hover:bg-[#fafaf7]">
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-[7px]">
                      <span className="text-[16px]">{t.icon}</span>
                      <span className="font-medium text-[#18181a]">{t.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3">{t.date}</td>
                  <td className="py-2.5 px-3">{t.pax} người</td>
                  <td className="py-2.5 px-3 font-medium text-[#18181a]">{t.allowance}</td>
                  <td className="py-2.5 px-3 font-semibold text-[#166a45]">{t.bonus}</td>
                  <td className="py-2.5 px-3 font-semibold text-[#166a45]">{t.total}</td>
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
    </div>
  );
}
