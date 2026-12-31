import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatVNĐ } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ErrorState } from '../../components/ui/ErrorState';
import { Modal } from '../../components/ui/Modal';
import { TourCard } from '../../components/ui/TourCard';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { MoneyInput } from '../../components/ui/MoneyInput';
import { PIIMaskedField } from '../../components/ui/PIIMaskedField';
import { ScheduleMonthNavigator, ScheduleEmptyFilterState, TourEmptyMonthState } from '../../components/ui/ScheduleMonthFilterBar';
import {
  filterSchedulesByMonth,
  getVietnamDateInfo,
  doesSlotContainDate,
} from '../../utils/scheduleFilter.util';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { toursApi, costsApi, uploadApi } from '../../lib/api';
import { useRealtimeRefresh } from '../../lib/realtimeSync';

interface HDVTour {
  id: number;
  scheduleId?: number;
  name: string;
  icon: string;
  date: string;
  endDate: string;
  startDateRaw?: string;
  endDateRaw?: string;
  loc: string;
  pax: number;
  maxPax?: number;
  price?: number;
  image?: string;
  status: 'upcoming' | 'done';
  guide: string;
  customers: Array<{
    cid?: number;
    customer_id?: number;
    citizen_id?: string;
    name: string;
    phone: string;
    seats: number;
    note?: string;
  }>;
}

export default function HDVTours() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const vnInfo = getVietnamDateInfo();
  const monthFilter = searchParams.get('thang') || vnInfo.currentYm;
  const selectedDate = searchParams.get('ngay') || null;

  const handleMonthChange = (newYm: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('thang', newYm);
      next.delete('ngay');
      return next;
    });
  };

  const handleSelectDate = (dateYmd: string | null) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (dateYmd) {
        next.set('ngay', dateYmd);
        const targetYm = dateYmd.substring(0, 7);
        next.set('thang', targetYm);
      } else {
        next.delete('ngay');
      }
      return next;
    });
  };

  const handleResetToday = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('thang');
      next.delete('ngay');
      return next;
    });
  };

  const handleToggleAll = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (monthFilter === 'tat-ca') {
        next.delete('thang');
      } else {
        next.set('thang', 'tat-ca');
      }
      next.delete('ngay');
      return next;
    });
  };

  useEffect(() => {
    if (selectedDate) {
      const timer = setTimeout(() => {
        const el = document.querySelector('[data-highlighted-slot="true"]');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [selectedDate, monthFilter]);

  const [tours, setTours] = useState<HDVTour[]>([]);
  const [selectedTour, setSelectedTour] = useState<HDVTour | null>(null);
  const [showCostModal, setShowCostModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<{ message: string; code?: string } | null>(null);

  // Cost modal states
  const [costCat, setCostCat] = useState('Xe đưa đón / Phương tiện');
  const [customCostCat, setCustomCostCat] = useState('');
  const [costAmt, setCostAmt] = useState('');
  const [costDate, setCostDate] = useState(new Date().toISOString().split('T')[0]);
  const [costNote, setCostNote] = useState('');
  const [costBillUrl, setCostBillUrl] = useState('');

  const fetchTours = async () => {
    try {
      setLoading(true);
      setApiError(null);
      const res = await toursApi.list();
      const serverTours = res.data?.data;
      if (Array.isArray(serverTours)) {
        const formatD = (dStr: string) => {
          if (!dStr) return '20/06';
          const parts = dStr.split('-');
          return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dStr;
        };

        const mapped: HDVTour[] = serverTours.map((r: any) => ({
          id: r.id,
          scheduleId: r.schedule_id,
          name: r.name,
          icon: r.icon || '',
          date: formatD(r.start_date),
          endDate: formatD(r.end_date),
          startDateRaw: r.start_date || '',
          endDateRaw: r.end_date || '',
          loc: r.location || 'Hà Giang',
          pax: r.booked_pax || 0,
          maxPax: r.max_pax || 20,
          price: Number(r.base_price) || 2500000,
          image: r.cover_image || r.image || 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=800&q=80',
          status: r.status === 'completed' || r.status === 'done' ? 'done' : 'upcoming',
          guide: r.guide_name || 'Chưa phân công',
          customers: Array.isArray(r.custs)
            ? r.custs
                .filter((c: any) => {
                  const st = String(c.status || c.booking_status || '').toLowerCase();
                  return st !== 'forfeited' && st !== 'cancelled' && c.pay !== 'Bỏ cọc' && c.pay !== 'Đã hủy';
                })
                .map((c: any) => ({
                  cid: c.customer_id || c.cid,
                  customer_id: c.customer_id || c.cid,
                  citizen_id: c.citizen_id || '',
                  name: c.name,
                  phone: c.phone,
                  seats: c.seats || 1,
                  note: c.transport || '',
                }))
            : [],
        }));
        setTours(mapped);
      }
    } catch (e: any) {
      console.warn('HDV tours fetch error:', e);
      setApiError({
        message: e.response?.data?.error || e.message || 'Không thể tải danh sách tour Hướng Dẫn Viên.',
        code: e.response?.status ? 'HTTP ' + e.response.status : undefined
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTours();
  }, []);

  useRealtimeRefresh(['tours', 'bookings'], () => {
    fetchTours();
  });

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await uploadApi.uploadBill(file);
      if (res.success && res.file?.url) {
        setCostBillUrl(res.file.url);
        toast.success('Đã tải hóa đơn lên máy chủ.');
      }
    } catch (err: any) {
      toast.warning('Tệp hóa đơn đã được chọn cục bộ.');
    }
  };

  const handleSendCost = async () => {
    if (!costAmt || isNaN(Number(costAmt))) {
      toast.warning('Vui lòng nhập số tiền chi phí hợp lệ!');
      return;
    }
    if (!costNote) {
      toast.warning('Vui lòng nhập lý do và mô tả chi phí!');
      return;
    }

    const finalCategory = costCat === 'Khác (Tự nhập hạng mục...)'
      ? (customCostCat.trim() || 'Chi phí khác')
      : costCat;

    try {
      await costsApi.create({
        tour_schedule_id: selectedTour?.scheduleId || null,
        category: finalCategory,
        amount: Number(costAmt),
        incurred_date: costDate,
        note: costNote,
        receipt_url: costBillUrl || null,
      });

      toast.success('Đã gửi báo cáo chi phí thành công lên Founder duyệt!');
      setShowCostModal(false);
      setCostCat('Xe đưa đón / Phương tiện');
      setCustomCostCat('');
      setCostAmt('');
      setCostNote('');
      setCostBillUrl('');
    } catch (e) {
      toast.error('Lỗi khi gửi báo cáo chi phí.');
    }
  };

  const filteredTours = filterSchedulesByMonth(tours, monthFilter);

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#E2E8E3]">
        <h1 className="text-2xl font-bold text-[#17201A] tracking-tight">
          Tour được phân công — {user?.full_name || 'Hướng dẫn viên'}
        </h1>
      </div>

      <ScheduleMonthNavigator
        currentYm={monthFilter}
        onChangeMonth={handleMonthChange}
        selectedDate={selectedDate}
        onSelectDate={handleSelectDate}
        onResetToday={handleResetToday}
        onToggleAll={handleToggleAll}
      />

      {filteredTours.length === 0 ? (
        <TourEmptyMonthState onShowAll={handleToggleAll} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredTours.map((t) => {
            const isHighlighted = !!selectedDate && doesSlotContainDate(t, selectedDate);
            return (
              <div
                key={t.id}
                data-highlighted-slot={isHighlighted ? "true" : undefined}
                className={`rounded-xl transition-all ${
                  isHighlighted ? 'ring-2 ring-[#166534] bg-[#F0FDF4]/70 border border-[#166534]' : ''
                }`}
              >
                <TourCard
                  id={t.id}
                  code={(t as any).code}
                  title={t.name}
                  location={t.loc}
                  startDate={t.date}
                  bookedPax={t.pax}
                  maxPax={t.maxPax || 20}
                  price={t.price || 2500000}
                  image={t.image}
                  status={t.status === 'done' ? 'completed' : 'open'}
                  statusLabel={t.status === 'done' ? 'Đã hoàn thành' : 'Sắp diễn ra'}
                  onView={() => setSelectedTour(t)}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* PASSENGERS & OPERATIONAL TOUR MODAL */}
      {selectedTour && (
        <Modal
          isOpen={!!selectedTour}
          onClose={() => setSelectedTour(null)}
          title={selectedTour.name}
          maxWidth="max-w-[620px]"
        >
          <div className="flex gap-[6px] flex-wrap mb-[14px]">
            <span className="text-[10.5px] px-[7px] py-[2px] rounded-[4px] bg-[#f5f4f0] text-[#52524e] border border-[#e4e3de]">
              {selectedTour.date} - {selectedTour.endDate}
            </span>
            <span className="text-[10.5px] px-[7px] py-[2px] rounded-[4px] bg-[#f5f4f0] text-[#52524e] border border-[#e4e3de]">
              {selectedTour.loc}
            </span>
            <span className="text-[10.5px] px-[7px] py-[2px] rounded-[4px] bg-[#f5f4f0] text-[#52524e] border border-[#e4e3de]">
              {selectedTour.pax} hành khách
            </span>
            <Badge variant={selectedTour.status === 'done' ? 'green' : 'blue'}>
              {selectedTour.status === 'done' ? 'Hoàn thành' : 'Sắp diễn ra'}
            </Badge>
          </div>

          <div className="flex items-center justify-between mt-[16px] mb-[8px]">
            <div className="text-[11px] font-semibold uppercase text-[#8f8f8a]">
              DANH SÁCH HÀNH KHÁCH TRONG ĐOÀN ({selectedTour.customers.length})
            </div>
            <Button
              size="xs"
              variant="primary"
              onClick={() => setShowCostModal(true)}
            >
              + Báo cáo chi phí tour
            </Button>
          </div>

          {selectedTour.customers.length === 0 ? (
            <div className="text-center py-6 text-xs text-[#8f8f8a]">
              Chưa có hành khách đặt chỗ trong tour này.
            </div>
          ) : (
            <table className="w-full text-left text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-[#e4e3de]">
                  <th className="py-2 text-[11px] font-semibold uppercase text-[#8f8f8a]">Họ tên</th>
                  <th className="py-2 text-[11px] font-semibold uppercase text-[#8f8f8a]">CCCD (PII)</th>
                  <th className="py-2 text-[11px] font-semibold uppercase text-[#8f8f8a]">Điện thoại</th>
                  <th className="py-2 text-[11px] font-semibold uppercase text-[#8f8f8a]">Số chỗ</th>
                  <th className="py-2 text-[11px] font-semibold uppercase text-[#8f8f8a]">Ghi chú</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4e3de]">
                {selectedTour.customers.map((c, i) => (
                  <tr key={i} className="hover:bg-[#fafaf7]">
                    <td className="py-2.5 font-medium text-[#18181a]">{c.name}</td>
                    <td className="py-2.5 whitespace-nowrap">
                      <PIIMaskedField
                        targetType="customer"
                        customerId={c.customer_id || c.cid}
                        maskedValue={c.citizen_id}
                      />
                    </td>
                    <td className="py-2.5 text-[#52524e]">{c.phone}</td>
                    <td className="py-2.5">{c.seats} người</td>
                    <td className="py-2.5 text-[#8f8f8a] text-[12px]">{c.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="mt-[18px] flex justify-end">
            <Button size="sm" onClick={() => setSelectedTour(null)}>
              Đóng
            </Button>
          </div>
        </Modal>
      )}

      {/* COST RECORDING MODAL FOR HDV */}
      {showCostModal && (
        <Modal
          isOpen={showCostModal}
          onClose={() => setShowCostModal(false)}
          title="Báo cáo chi phí phát sinh sau tour"
        >
          <div className="space-y-[12px]">
            <div className="p-[8px_12px] bg-[#e6f4ee] rounded-[6px] text-[12px] text-[#166a45]">
              Khoản chi phí này sẽ được chuyển lên Trưởng ban HDV và Founder phê duyệt.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[10px]">
              <Select
                label="Hạng mục chi phí"
                value={costCat}
                onChange={(e) => setCostCat(e.target.value)}
              >
                <option value="Xe đưa đón / Phương tiện">Xe đưa đón / Phương tiện</option>
                <option value="Ăn uống phát sinh">Ăn uống phát sinh</option>
                <option value="Vé tham quan / Cáp treo">Vé tham quan / Cáp treo</option>
                <option value="Thuê homestay / Khách sạn">Thuê homestay / Khách sạn</option>
                <option value="Y tế / Thuốc men / Sơ cứu">Y tế / Thuốc men / Sơ cứu</option>
                <option value="Bảo hiểm / Cứu hộ">Bảo hiểm / Cứu hộ</option>
                <option value="Thuê Porter / Cửu vạn">Thuê Porter / Cửu vạn</option>
                <option value="Dụng cụ / Đồ trekking">Dụng cụ / Đồ trekking</option>
                <option value="Khác (Tự nhập hạng mục...)">Khác (Tự nhập hạng mục...)</option>
              </Select>
              <MoneyInput
                label="Số tiền thực tế (VNĐ) *"
                placeholder="500000"
                value={costAmt}
                onChange={(_, num) => setCostAmt(String(num))}
              />
            </div>
            {costCat === 'Khác (Tự nhập hạng mục...)' && (
              <Input
                label="Tên hạng mục chi phí tự nhập *"
                placeholder="Nội dung chi"
                value={customCostCat}
                onChange={(e) => setCustomCostCat(e.target.value)}
                required
              />
            )}
            <Input
              label="Ngày phát sinh"
              type="date"
              value={costDate}
              onChange={(e) => setCostDate(e.target.value)}
            />
            <Textarea
              label="Lý do & Mô tả chi tiết *"
              placeholder="Ghi chú"
              value={costNote}
              onChange={(e) => setCostNote(e.target.value)}
            />
            <div>
              <label className="block text-xs font-semibold text-[#18181a] mb-1">
                Đính kèm ảnh hóa đơn / biên lai
              </label>
              <input
                type="file"
                accept="image/*,.pdf"
                onChange={handleFileUpload}
                className="text-xs text-[#52524e]"
              />
            </div>

            <div className="flex gap-[8px] pt-[6px] justify-end">
              <Button variant="primary" onClick={handleSendCost}>
                Gửi duyệt chi phí
              </Button>
              <Button onClick={() => setShowCostModal(false)}>Hủy</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
