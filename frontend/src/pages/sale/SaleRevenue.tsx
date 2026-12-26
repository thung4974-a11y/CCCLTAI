import { formatVNĐ } from '../../utils/format';
import React, { useState, useEffect, useMemo } from 'react';
import { Card } from '../../components/ui/Card';
import { MetricCard } from '../../components/ui/MetricCard';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { useAuth } from '../../context/AuthContext';
import { toursApi } from '../../lib/api';
import { useSearchParams } from 'react-router-dom';
import { ScheduleMonthNavigator } from '../../components/ui/ScheduleMonthFilterBar';
import { getInitialFinanceMonth, saveFinanceMonthSession } from '../../utils/financeMonth.util';
import { getVietnamDateInfo } from '../../utils/scheduleFilter.util';
import { extractVietnamDateOnly } from '../../utils/dateFilter.util';
import { calculateScheduleRevenue, getActiveSchedulePax } from '../../utils/bookingPayment';

export default function SaleRevenue() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [currentYm, setCurrentYm] = useState<string>(() => getInitialFinanceMonth(searchParams, true));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [tours, setTours] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedTour, setSelectedTour] = useState<any | null>(null);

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

  const getSaleCommRate = () => {
    if (!user) return 0.08;
    const custom = (user as any).custom_commission_rate || (user as any).custom_commission;
    if (custom) {
      const parsed = parseFloat(String(custom).replace('%', '').trim());
      if (!isNaN(parsed) && parsed > 0) return parsed / 100;
    }
    const lvl = (user.level || user.role || '').toLowerCase();
    if (lvl.includes('sale 5') || lvl.includes('s5')) return 0.095;
    if (lvl.includes('sale 4') || lvl.includes('s4')) return 0.09;
    if (lvl.includes('sale 3') || lvl.includes('s3')) return 0.10;
    if (lvl.includes('sale 2') || lvl.includes('s2')) return 0.09;
    if (lvl.includes('sale 1') || lvl.includes('s1')) return 0.08;
    return 0.08;
  };

  const commRate = getSaleCommRate();
  const commPercentStr = `${(commRate * 100).toFixed(commRate * 100 % 1 === 0 ? 0 : 1)}%`;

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

        const myToursList: any[] = [];

        for (const t of serverTours) {
          const custs = Array.isArray(t.custs) ? t.custs : [];
          // Filter customers added by this sale employee
          const myCusts = custs.filter((c: any) => c.creator_id === user?.id || (user?.role === 'founder'));
          
          if (myCusts.length > 0 || (user?.role === 'founder' && custs.length > 0)) {
            const myPax = getActiveSchedulePax(myCusts);
            const myRev = calculateScheduleRevenue(myCusts, { base_price: t.base_price, combo_price: t.combo_price, medal_price: t.medal_price }).paidRevenue;
            const isDone = t.status === 'completed' || t.status === 'done' || t.is_done;
            const commRate = getSaleCommRate();
            const myBreakdown = (t.sale_breakdown || []).find((b: any) => b.userId === user?.id);
            const commAmount = myBreakdown ? Number(myBreakdown.totalCommission || 0) : Math.round(myRev * commRate);

            myToursList.push({
              id: t.schedule_id || t.id,
              name: t.name,
              icon: t.icon || '⛰️',
              loc: t.location || 'Miền Bắc',
              date: formatD(t.start_date),
              start_date: t.start_date || '',
              pax: myPax,
              myRev: myRev,
              commRate: commRate,
              commAmount: commAmount,
              status: isDone ? 'done' : 'upcoming',
              custs: myCusts,
            });
          }
        }

        setTours(myToursList);
      }
    } catch (e) {
      console.warn('Sale revenue fetch error:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTours();
  }, [user]);

  const monthTours = useMemo(() => {
    if (currentYm === 'tat-ca') return tours;
    return tours.filter((t: any) => {
      const ymd = extractVietnamDateOnly(t.start_date || t.date);
      return ymd && ymd.substring(0, 7) === currentYm;
    });
  }, [tours, currentYm]);

  const totalMyRev = monthTours.reduce((sum: number, t: any) => sum + t.myRev, 0);
  const totalComm = monthTours.reduce((sum: number, t: any) => sum + t.commAmount, 0);
  const doneToursCount = monthTours.filter((t: any) => t.status === 'done').length;

  return (
    <div className="space-y-[18px]">
      <div className="mb-[22px]">
        <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
          Doanh thu Tour Cá Nhân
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
          label="Tổng doanh thu của tôi"
          value={formatVNĐ(totalMyRev)}
          variant="green"
        />
        <MetricCard
          label={`Hoa hồng tích lũy (${commPercentStr})`}
          value={formatVNĐ(totalComm)}
          variant="amber"
        />
        <MetricCard
          label="Số tour có khách"
          value={monthTours.length.toString()}
          subtext={`${doneToursCount} tour đã hoàn thành`}
          variant="blue"
        />
      </div>

      {/* MY TOURS TABLE */}
      <Card title="Tour có khách của tôi">
        {monthTours.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#8f8f8a]">
            Bạn chưa có khách đặt chỗ nào trong các tour. Hãy vào mục Tuyến Tour để tạo booking.
          </div>
        ) : (
          <table className="w-full text-left text-[13px] border-collapse">
            <thead>
              <tr className="border-b border-[#e4e3de]">
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Tour</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Ngày</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Khách chốt</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">DT tour (Tôi)</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Hoa hồng ({commPercentStr})</th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase text-[#8f8f8a]">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4e3de]">
              {monthTours.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => setSelectedTour(t)}
                  className="hover:bg-[#fafaf7] cursor-pointer transition-colors"
                >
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
                  <td className="py-2.5 px-3 font-semibold text-[#18181a]">{t.pax} khách</td>
                  <td className="py-2.5 px-3 font-medium">{formatVNĐ(t.myRev)}</td>
                  <td className="py-2.5 px-3 font-semibold text-[#166a45]">
                    {formatVNĐ(t.commAmount)}
                  </td>
                  <td className="py-2.5 px-3">
                    <Badge variant={t.status === 'done' ? 'green' : 'blue'}>
                      {t.status === 'done' ? 'Đã hoàn thành' : 'Sắp tới'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* TOUR DETAIL MODAL */}
      {selectedTour && (
        <Modal
          isOpen={!!selectedTour}
          onClose={() => setSelectedTour(null)}
          title={`${selectedTour.icon} ${selectedTour.name}`}
        >
          <div className="flex gap-[6px] flex-wrap mb-[14px]">
            <span className="text-[10.5px] px-[7px] py-[2px] rounded-[4px] bg-[#f5f4f0] text-[#52524e] border border-[#e4e3de]">
              Khởi hành: {selectedTour.date}
            </span>
            <span className="text-[10.5px] px-[7px] py-[2px] rounded-[4px] bg-[#f5f4f0] text-[#52524e] border border-[#e4e3de]">
              {selectedTour.loc}
            </span>
            <span className="text-[10.5px] px-[7px] py-[2px] rounded-[4px] bg-[#f5f4f0] text-[#52524e] border border-[#e4e3de]">
              {selectedTour.pax} khách của bạn
            </span>
            <Badge variant={selectedTour.status === 'done' ? 'green' : 'blue'}>
              {selectedTour.status === 'done' ? 'Đã hoàn thành' : 'Sắp diễn ra'}
            </Badge>
          </div>

          <div className="grid grid-cols-2 gap-[10px] mb-[16px]">
            <MetricCard
              label="Doanh thu quy về bạn"
              value={formatVNĐ(selectedTour.myRev)}
              variant="green"
            />
            <MetricCard
              label="Hoa hồng nhận được"
              value={formatVNĐ(selectedTour.commAmount)}
              variant="amber"
            />
          </div>

          <div className="text-[11px] font-semibold uppercase text-[#8f8f8a] mb-[8px]">
            DANH SÁCH KHÁCH HÀNG BẠN ĐÃ CHỐT ({selectedTour.custs?.length || 0})
          </div>
          <div className="divide-y divide-[#e4e3de] text-[13px] mb-[16px] max-h-48 overflow-y-auto">
            {selectedTour.custs?.map((c: any, i: number) => (
              <div key={i} className="flex justify-between py-[6px] items-center">
                <div>
                  <span className="font-medium text-[#18181a]">{c.name}</span>
                  <span className="text-[11px] text-[#8f8f8a] ml-2">({c.phone})</span>
                </div>
                <div className="text-right">
                  <span className="font-semibold text-[#166a45]">
                    {formatVNĐ(c.paid_amount)}
                  </span>
                  <span className="text-[11px] text-[#8f8f8a] ml-2">({c.seats || 1} chỗ)</span>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <Button size="sm" onClick={() => setSelectedTour(null)}>
              Đóng
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
