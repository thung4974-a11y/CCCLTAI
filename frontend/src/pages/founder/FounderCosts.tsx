import React, { useState, useEffect } from 'react';
import { formatVNĐ } from '../../utils/format';
import { Card } from '../../components/ui/Card';
import { MetricCard } from '../../components/ui/MetricCard';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Input, Select } from '../../components/ui/Input';
import { MoneyInput } from '../../components/ui/MoneyInput';
import { useToast } from '../../context/ToastContext';
import { costsApi } from '../../lib/api';

interface CostItem {
  id: number;
  desc: string;
  category: string;
  amount: number;
  date: string;
  recordedBy: string;
  status: 'pending' | 'approved' | 'rejected';
}

export default function FounderCosts() {
  const { toast, confirm } = useToast();
  const [costs, setCosts] = useState<CostItem[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [loading, setLoading] = useState(false);

  // Form states
  const [newDesc, setNewDesc] = useState('');
  const [newCat, setNewCat] = useState('Xe cộ');
  const [newAmt, setNewAmt] = useState('');

  const fetchCosts = async () => {
    try {
      setLoading(true);
      const res = await costsApi.list();
      const rows = res.data?.data;
      if (Array.isArray(rows)) {
        const mapped: CostItem[] = rows.map((r: any) => ({
          id: r.id,
          desc: r.note || r.description || r.category || 'Chi phí phát sinh',
          category: r.category || 'Vận hành',
          amount: Number(r.amount) || 0,
          date: r.incurred_date ? new Date(r.incurred_date).toLocaleDateString('vi-VN') : new Date(r.created_at).toLocaleDateString('vi-VN'),
          recordedBy: r.recorder_name || 'Nhân sự',
          status: r.status === 'approved' ? 'approved' : r.status === 'rejected' ? 'rejected' : 'pending',
        }));
        setCosts(mapped);
      }
    } catch (e) {
      console.warn('API costs list error:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCosts();
  }, []);

  const handleApprove = async (id: number) => {
    setCosts((prev) =>
      prev.map((c) => (c.id === id ? { ...c, status: 'approved' } : c))
    );
    try {
      await costsApi.approve(id);
      fetchCosts();
    } catch (e) {
      console.warn("Backend cost approve note:", e);
    }
    toast.success('Đã phê duyệt khoản chi phí thành công!');
  };

  const handleReject = async (id: number) => {
    setCosts((prev) =>
      prev.map((c) => (c.id === id ? { ...c, status: 'rejected' } : c))
    );
    try {
      await costsApi.reject(id);
      fetchCosts();
    } catch (e) {
      console.warn("Backend cost reject note:", e);
    }
    toast.info('Đã từ chối khoản chi phí.');
  };

  const handleDeleteCost = (id: number) => {
    confirm({
      title: 'Xóa khoản chi phí',
      message: 'Bạn có chắc chắn muốn xóa vĩnh viễn khoản chi phí này không?',
      confirmText: 'Xác nhận xóa',
      variant: 'danger',
      onConfirm: async () => {
        setCosts((prev) => prev.filter((c) => c.id !== id));
        try {
          await costsApi.delete(id);
          fetchCosts();
        } catch (e) {
          console.warn("Backend cost delete note:", e);
        }
        toast.success('Đã xóa khoản chi phí thành công!');
      },
    });
  };

  const handleAddCost = async () => {
    if (!newDesc || !newAmt) {
      toast.warning('Vui lòng nhập đầy đủ mô tả và số tiền chi phí!');
      return;
    }
    const amtNum = parseInt(newAmt, 10) || 0;
    const newCost: CostItem = {
      id: Date.now(),
      desc: newDesc,
      category: newCat,
      amount: amtNum,
      date: new Date().toLocaleDateString('vi-VN'),
      recordedBy: 'Founder',
      status: 'approved',
    };
    setCosts([newCost, ...costs]);
    setShowAddModal(false);

    try {
      await costsApi.create({
        description: newDesc,
        category: newCat,
        amount: amtNum,
      });
      fetchCosts();
    } catch (e) {
      console.warn("Backend cost create note:", e);
    }

    setNewDesc('');
    setNewAmt('');
    toast.success('Đã ghi nhận chi phí thành công!');
  };

  const pendingCosts = costs.filter((c) => c.status === 'pending');
  const totalApproved = costs
    .filter((c) => c.status === 'approved')
    .reduce((sum, c) => sum + c.amount, 0);

  return (
    <div className="space-y-[18px]">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between mb-[22px] gap-[8px]">
        <div>
          <h1 className="font-sans text-[24px] font-normal text-[#18181a] tracking-[-0.2px]">
            Quản lý Chi phí
          </h1>
        </div>
        <Button variant="primary" onClick={() => setShowAddModal(true)}>
          + Nhập chi phí mới
        </Button>
      </div>

      {/* METRIC CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-[10px]">
        <MetricCard
          label="Tổng chi phí đã duyệt"
          value={formatVNĐ(totalApproved)}
          variant="green"
        />
        <MetricCard
          label="Khoản chi chờ duyệt"
          value={pendingCosts.length.toString()}
          variant={pendingCosts.length > 0 ? 'amber' : 'default'}
        />
        <MetricCard
          label="Tổng số khoản mục"
          value={costs.length.toString()}
          variant="default"
        />
      </div>

      {/* PENDING EXPENSES TABLE */}
      {pendingCosts.length > 0 && (
        <Card>
          <div className="flex justify-between items-center mb-[14px]">
            <h2 className="font-sans text-[18px] font-normal text-[#18181a]">
              Các Khoản Chi Đang Chờ Phê Duyệt ({pendingCosts.length})
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px] border-collapse">
              <thead>
                <tr className="border-b border-[#e4e3de] bg-[#fafaf8]">
                  <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">MÔ TẢ CHI PHÍ</th>
                  <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">DANH MỤC</th>
                  <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">NGƯỜI GỬI</th>
                  <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">NGÀY TẠO</th>
                  <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">SỐ TIỀN</th>
                  <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">THAO TÁC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4e3de]">
                {pendingCosts.map((c) => (
                  <tr key={c.id} className="hover:bg-[#f5f4f0]/50 transition-colors">
                    <td className="py-3 px-3 font-medium text-[#18181a]">{c.desc}</td>
                    <td className="py-3 px-3">
                      <span className="inline-block px-2 py-0.5 text-[11px] rounded bg-[#e8f0fb] text-[#1a5fa8]">
                        {c.category}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-[#52524e]">{c.recordedBy}</td>
                    <td className="py-3 px-3 text-[#8f8f8a]">{c.date}</td>
                    <td className="py-3 px-3 text-right font-semibold text-[#18181a]">
                      {c.amount.toLocaleString('vi-VN')}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="flex justify-end gap-[6px]">
                        <Button size="xs" variant="primary" onClick={() => handleApprove(c.id)}>
                          Duyệt
                        </Button>
                        <Button size="xs" variant="secondary" onClick={() => handleReject(c.id)}>
                          Từ chối
                        </Button>
                        <Button size="xs" variant="danger" onClick={() => handleDeleteCost(c.id)}>
                          Xóa
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ALL COSTS TABLE */}
      <Card>
        <div className="flex justify-between items-center mb-[14px]">
          <h2 className="font-sans text-[18px] font-normal text-[#18181a]">
            Tất Cả Lịch Sử Chi Phí ({costs.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px] border-collapse">
            <thead>
              <tr className="border-b border-[#e4e3de] bg-[#fafaf8]">
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">MÔ TẢ CHI PHÍ</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">DANH MỤC</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">NGƯỜI GỬI</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">NGÀY</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a]">TRẠNG THÁI</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">SỐ TIỀN</th>
                <th className="py-2.5 px-3 font-semibold text-[#8f8f8a] text-right">THAO TÁC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4e3de]">
              {costs.map((c) => (
                <tr key={c.id} className="hover:bg-[#f5f4f0]/50 transition-colors">
                  <td className="py-3 px-3 font-medium text-[#18181a]">{c.desc}</td>
                  <td className="py-3 px-3">
                    <span className="inline-block px-2 py-0.5 text-[11px] rounded bg-[#f5f4f0] text-[#52524e]">
                      {c.category}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-[#52524e]">{c.recordedBy}</td>
                  <td className="py-3 px-3 text-[#8f8f8a]">{c.date}</td>
                  <td className="py-3 px-3">
                    <Badge variant={c.status === 'approved' ? 'green' : c.status === 'rejected' ? 'red' : 'amber'}>
                      {c.status === 'approved' ? 'Đã duyệt' : c.status === 'rejected' ? 'Từ chối' : 'Chờ duyệt'}
                    </Badge>
                  </td>
                  <td className="py-3 px-3 text-right font-semibold text-[#18181a]">
                    {c.amount.toLocaleString('vi-VN')}
                  </td>
                  <td className="py-3 px-3 text-right">
                    <Button size="xs" variant="danger" onClick={() => handleDeleteCost(c.id)}>
                      Xóa
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ADD COST MODAL */}
      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Nhập Khoản Chi Phí Mới"
        maxWidth="max-w-[500px]"
      >
        <div className="space-y-[12px]">
          <Input
            label="Mô tả khoản chi *"
            placeholder="Nội dung chi"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
          />

          <div className="grid grid-cols-2 gap-[10px]">
            <Select
              label="Danh mục chi *"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
            >
              <option value="Xe cộ">Xe cộ đưa đón</option>
              <option value="Lưu trú">Khách sạn / Homestay</option>
              <option value="Ăn uống">Ăn uống đoàn</option>
              <option value="Vé tham quan">Vé thắng cảnh</option>
              <option value="Marketing">Marketing / Quảng cáo</option>
              <option value="Văn phòng">Chi phí văn phòng</option>
              <option value="Y tế / Bảo hiểm">Y tế / Bảo hiểm / Cứu hộ</option>
              <option value="Porter / Dụng cụ">Porter / Dụng cụ trekking</option>
              <option value="Khác">Khác (Tự nhập...)</option>
            </Select>

            <MoneyInput
              label="Số tiền (VNĐ) *"
              placeholder="3000000"
              value={newAmt}
              onChange={(_, num) => setNewAmt(String(num))}
            />
          </div>

          <div className="flex justify-end gap-[8px] pt-[6px]">
            <Button variant="primary" onClick={handleAddCost}>
              Lưu Khoản Chi
            </Button>
            <Button onClick={() => setShowAddModal(false)}>Hủy</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
