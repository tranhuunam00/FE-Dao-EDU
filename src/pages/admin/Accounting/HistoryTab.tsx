import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, Row, Col, Button, Table, Typography, Space, Tag, Spin, App, Modal, Popconfirm, Select, DatePicker, Form, Input, Checkbox, Tooltip, Alert } from 'antd';
import { LockOutlined, UnlockOutlined, CheckCircleOutlined, DeleteOutlined, CloseCircleOutlined, ArrowLeftOutlined, DownloadOutlined, QrcodeOutlined, PrinterOutlined, CopyOutlined, ClockCircleOutlined, DollarOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import api from '../../../services/api';


const { Text } = Typography;

const cardStyle = { border: 'none', background: 'var(--card-bg)' };

const exportCSV = (data: any[], filename: string, headers: string[], keys: string[]) => {
  const rows = [headers.join(','), ...data.map(r => keys.map(k => `"${r[k] ?? ''}"`).join(','))];
  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
};

interface HistoryTabProps {
  isActive: boolean;
}

export const HistoryTab: React.FC<HistoryTabProps> = ({ isActive }) => {
  const { message } = App.useApp();

  const [periods, setPeriods] = useState<any[]>([]);
  const [periodsLoading, setPeriodsLoading] = useState(false);

  const [selectedPeriodId, setSelectedPeriodId] = useState<string | null>(null);
  const [periodDetail, setPeriodDetail] = useState<any>(null);
  const [periodDetailLoading, setPeriodDetailLoading] = useState(false);
  const [ordersFilter, setOrdersFilter] = useState<'All' | 'Paid' | 'Unpaid'>('All');

  // Breakdown Modal
  const [detailVisible, setDetailVisible] = useState(false);
  const [detailTitle, setDetailTitle] = useState('');
  const [detailItems, setDetailItems] = useState<any[]>([]);
  const [detailSessions, setDetailSessions] = useState<any[]>([]);
  const [detailAuditLogs, setDetailAuditLogs] = useState<any[]>([]);
  const [detailType, setDetailType] = useState<'student' | 'teacher'>('student');

  // Payment Edit Modal
  const [isPaymentModalVisible, setIsPaymentModalVisible] = useState(false);
  const [paymentForm] = Form.useForm();
  const [cancelForm] = Form.useForm();
  const [cancelVisible, setCancelVisible] = useState(false);
  const [receiptVisible, setReceiptVisible] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<any>(null);
  const [currentOrder, setCurrentOrder] = useState<any>(null);
  const [qrRequest, setQrRequest] = useState<any>(null);
  const [qrVisible, setQrVisible] = useState(false);

  const [periodsSearch, setPeriodsSearch] = useState('');
  const [periodsTypeFilter, setPeriodsTypeFilter] = useState<'All' | 'tuition' | 'salary'>('All');
  const [studentSearch, setStudentSearch] = useState('');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>('All');

  // Thu hàng loạt (tick chọn nhiều học sinh)
  // Lựa chọn gắn với "phạm vi" (đợt + bộ lọc): đổi đợt/bộ lọc/tìm kiếm là tự bỏ tick,
  // để không bao giờ thu nhầm một đơn đang bị ẩn khỏi bảng.
  const [selection, setSelection] = useState<{ scope: string; ids: string[] }>({ scope: '', ids: [] });
  const [bulkVisible, setBulkVisible] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkForm] = Form.useForm();

  // Danh sách đơn đang hiển thị theo bộ lọc hiện tại (dùng cho bảng + "chọn tất cả").
  const filteredOrders: any[] = useMemo(() => {
    if (!periodDetail?.orders) return [];
    const query = studentSearch.toLowerCase().trim();
    return periodDetail.orders.filter((o: any) => {
      // 1. Status Filter
      if (ordersFilter === 'Paid' && o.status !== 'Paid') return false;
      if (ordersFilter === 'Unpaid' && o.status !== 'Unpaid') return false;

      // 2. Method/QR Filter
      if (paymentMethodFilter !== 'All') {
        if (paymentMethodFilter === 'cash') {
          if (o.status !== 'Paid' || o.paymentMethod !== 'cash') return false;
        } else if (paymentMethodFilter === 'bank_transfer') {
          if (o.status !== 'Paid' || o.paymentMethod !== 'bank_transfer') return false;
        } else if (paymentMethodFilter === 'claimed') {
          if (o.status === 'Paid' || !o.paymentRequest?.claimedAt) return false;
        }
      }

      // 3. Search query
      if (!query) return true;
      return (o.code || '').toLowerCase().includes(query) || (o.name || '').toLowerCase().includes(query);
    });
  }, [periodDetail, ordersFilter, paymentMethodFilter, studentSearch]);

  // Chỉ đơn học phí chưa thu, trong đợt đang mở mới được tick.
  const canBulkCollect = periodDetail?.period?.type === 'tuition' && periodDetail?.period?.status === 'Active';
  const isOrderSelectable = (o: any) => canBulkCollect && o.status === 'Unpaid';
  const selectableOrders: any[] = useMemo(
    () => filteredOrders.filter((o: any) => isOrderSelectable(o)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredOrders, canBulkCollect],
  );
  const selectionScope = `${selectedPeriodId}|${ordersFilter}|${paymentMethodFilter}|${studentSearch.trim().toLowerCase()}`;
  const setSelectedOrderIds = (ids: string[]) => setSelection({ scope: selectionScope, ids });
  // Chỉ giữ những đơn vẫn đang hiển thị và vẫn chưa thu (sau khi tải lại dữ liệu).
  const selectedOrders: any[] = useMemo(() => {
    if (selection.scope !== selectionScope) return [];
    const ids = new Set(selection.ids);
    return selectableOrders.filter((o: any) => ids.has(o.id));
  }, [selectableOrders, selection, selectionScope]);
  const selectedOrderIds: string[] = selectedOrders.map((o: any) => o.id);
  const selectedTotal = selectedOrders.reduce((sum: number, o: any) => sum + Number(o.totalAmount || 0), 0);

  const bulkMethodFor = (order: any, mode: string) => {
    if (mode === 'cash' || mode === 'bank_transfer') return mode;
    // Tự động: PH đã báo nộp chuyển khoản -> chuyển khoản, còn lại -> tiền mặt (giống nút "Xác nhận đủ").
    return order.paymentRequest?.claimedAt ? 'bank_transfer' : 'cash';
  };

  const openBulkCollect = () => {
    if (selectedOrders.length === 0) return;
    bulkForm.setFieldsValue({ method: 'auto', paymentDate: dayjs(), note: '' });
    setBulkVisible(true);
  };

  const submitBulkCollect = async () => {
    if (bulkSubmitting) return;
    let values: any;
    try {
      values = await bulkForm.validateFields();
    } catch {
      return;
    }
    const orders = selectedOrders;
    if (orders.length === 0) {
      setBulkVisible(false);
      return;
    }
    const userNote = (values.note || '').trim();
    const items = orders.map((o: any) => {
      const paymentMethod = bulkMethodFor(o, values.method);
      const defaultNote = paymentMethod === 'bank_transfer' && o.paymentRequest?.claimedAt
        ? 'Xác nhận chuyển khoản Techcombank (PH đã báo nộp) - thu hàng loạt'
        : 'Thanh toán đủ - thu hàng loạt';
      return { orderId: o.id, paymentMethod, note: userNote || defaultNote };
    });
    const paymentDate = values.paymentDate && !dayjs(values.paymentDate).isSame(dayjs(), 'day')
      ? dayjs(values.paymentDate).startOf('day').add(12, 'hour').toISOString()
      : dayjs().toISOString();
    setBulkSubmitting(true);
    try {
      const { data } = await api.post(`/payment-periods/${periodDetail.period.id}/orders/bulk-confirm`, { items, paymentDate });
      const succeeded: string[] = data?.succeeded || [];
      const failed: { orderId: string; message: string }[] = data?.failed || [];
      setBulkVisible(false);
      setSelectedOrderIds([]);
      if (succeeded.length > 0) {
        message.success(`Đã xác nhận thu ${succeeded.length} học sinh`);
      }
      if (failed.length > 0) {
        const byId = new Map(orders.map((o: any) => [o.id, o]));
        Modal.warning({
          title: `${failed.length} đơn chưa được xác nhận`,
          content: (
            <div style={{ maxHeight: 300, overflowY: 'auto' }}>
              {failed.map((f) => {
                const o: any = byId.get(f.orderId);
                return (
                  <div key={f.orderId || Math.random()} style={{ padding: '4px 0' }}>
                    <b>{o ? `${o.code} - ${o.name}` : f.orderId}</b>: {f.message}
                  </div>
                );
              })}
            </div>
          ),
        });
      }
    } catch (err: any) {
      message.error(err.response?.data?.message || 'Lỗi khi thu hàng loạt');
    } finally {
      setBulkSubmitting(false);
      loadPeriodDetail(periodDetail.period.id);
    }
  };

  const loadPeriods = async () => {
    setPeriodsLoading(true);
    try {
      const { data } = await api.get('/payment-periods');
      setPeriods(data);
    } catch (err: any) {
      message.error(err.response?.data?.message || 'Lỗi khi tải danh sách đợt thanh toán');
    } finally {
      setPeriodsLoading(false);
    }
  };

  const loadPeriodDetail = async (id: string) => {
    setPeriodDetailLoading(true);
    try {
      const { data } = await api.get(`/payment-periods/${id}`);
      setPeriodDetail(data);
    } catch (err: any) {
      message.error(err.response?.data?.message || 'Lỗi khi tải chi tiết đợt thanh toán');
      setSelectedPeriodId(null);
    } finally {
      setPeriodDetailLoading(false);
    }
  };

  // Deep link từ thông báo "Phụ huynh báo đã nộp học phí":
  // /admin/accounting?tab=periods&periodId=...&paymentFilter=claimed&search=...
  const [searchParams] = useSearchParams();
  const deepLinkKey = searchParams.toString();
  useEffect(() => {
    const periodId = searchParams.get('periodId');
    if (!periodId) return;
    const filter = searchParams.get('paymentFilter');
    setOrdersFilter('All');
    setPaymentMethodFilter(filter && ['claimed', 'bank_transfer', 'cash'].includes(filter) ? filter : 'All');
    setStudentSearch(searchParams.get('search') || '');
    if (periodId === selectedPeriodId) {
      if (isActive) loadPeriodDetail(periodId);
    } else {
      setSelectedPeriodId(periodId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkKey]);

  useEffect(() => {
    if (isActive) {
      if (selectedPeriodId) {
        loadPeriodDetail(selectedPeriodId);
      } else {
        loadPeriods();
      }
    }
  }, [isActive, selectedPeriodId]);

  const handleTogglePeriodStatus = async (record: any) => {
    const newStatus = record.status === 'Active' ? 'Closed' : 'Active';
    try {
      await api.patch(`/payment-periods/${record.id}/status`, { status: newStatus });
      message.success(newStatus === 'Closed' ? 'Đã khóa đợt thanh toán thành công!' : 'Đã mở khóa đợt thanh toán!');
      if (selectedPeriodId === record.id) loadPeriodDetail(record.id);
      else loadPeriods();
    } catch (err: any) {
      message.error(err.response?.data?.message || 'Lỗi khi đổi trạng thái đợt');
    }
  };

  const handleDeletePeriod = async (id: string) => {
    try {
      await api.delete(`/payment-periods/${id}`);
      message.success('Xóa đợt thanh toán thành công');
      if (selectedPeriodId === id) {
        setSelectedPeriodId(null);
        setPeriodDetail(null);
      }
      loadPeriods();
    } catch (err: any) {
      message.error(err.response?.data?.message || 'Lỗi khi xóa đợt thanh toán');
    }
  };

  const handleConfirmFullPayment = async (order: any, type: string) => {
    try {
      const isBankClaimed = type === 'tuition' && !!order.paymentRequest?.claimedAt;
      await api.patch(`/payment-periods/orders/${type}/${order.id}`, {
        paidAmount: order.totalAmount,
        status: 'Paid',
        paymentMethod: isBankClaimed ? 'bank_transfer' : 'cash',
        paymentDate: dayjs().toISOString(),
        note: isBankClaimed ? 'Xác nhận chuyển khoản Techcombank (PH đã báo nộp)' : 'Thanh toán đủ',
      });
      message.success('Xác nhận thanh toán thành công');
      loadPeriodDetail(selectedPeriodId!);
    } catch (err: any) {
      message.error(err.response?.data?.message || 'Lỗi khi xác nhận thanh toán');
    }
  };

  const openCancelPayment = (order: any) => {
    setCurrentOrder(order);
    cancelForm.resetFields();
    setCancelVisible(true);
  };

  const handleRevertPayment = async () => {
    try {
      const values = await cancelForm.validateFields();
      await api.patch(`/payment-periods/orders/${periodDetail.period.type}/${currentOrder.id}`, { paidAmount: 0, status: 'Unpaid', paymentDate: null, note: values.reason });
      message.success('Đã hủy thanh toán');
      setCancelVisible(false);
      loadPeriodDetail(selectedPeriodId!);
    } catch (err: any) {
      message.error(err.response?.data?.message || 'Lỗi khi hủy thanh toán');
    }
  };

  const handleRemoveOrder = async (orderId: string, type: string) => {
    try {
      await api.delete(`/payment-periods/orders/${type}/${orderId}`);
      message.success('Đã xóa đơn hàng khỏi đợt thu');
      loadPeriodDetail(selectedPeriodId!);
    } catch (err: any) {
      message.error(err.response?.data?.message || 'Lỗi khi xóa đơn hàng');
    }
  };

  const openEditPayment = (order: any) => {
    setCurrentOrder(order);
    paymentForm.setFieldsValue({
      status: order.status,
      paymentMethod: order.paymentMethod || 'cash',
      paymentDate: order.paymentDate ? dayjs(order.paymentDate) : dayjs(),
      note: order.note
    });
    setIsPaymentModalVisible(true);
  };

  const saveEditPayment = async () => {
    try {
      const values = await paymentForm.validateFields();
      await api.patch(`/payment-periods/orders/${periodDetail.period.type}/${currentOrder.id}`, {
        status: values.status,
        paidAmount: values.status === 'Paid' ? currentOrder.totalAmount : 0,
        paymentMethod: values.status === 'Paid' ? values.paymentMethod : undefined,
        paymentDate: values.status === 'Paid' ? (values.paymentDate ? values.paymentDate.toISOString() : dayjs().toISOString()) : null,
        note: values.note
      });
      message.success('Cập nhật giao dịch thành công');
      setIsPaymentModalVisible(false);
      loadPeriodDetail(selectedPeriodId!);
    } catch (err: any) {
      if (err.response) message.error(err.response?.data?.message || 'Lỗi khi cập nhật giao dịch');
    }
  };


  const showTuitionQr = (order?: any) => {
    if (order) {
      setCurrentOrder(order);
      const content = `HP ${order.code || ''} ${order.name || ''}`.trim();
      // Lấy nội dung chuyển khoản tự sinh (giống nội dung phụ huynh thấy) để đối soát sao kê.
      if (order.id && order.status !== 'Paid') {
        api
          .post(`/tuition-payment-requests/bills/${order.id}/transfer-info`, {})
          .then(({ data }) => setQrRequest((prev: any) => ({ ...(prev || {}), ...data })))
          .catch(() => undefined);
      }
      setQrRequest(order.paymentRequest || {
        qrUrl: '/qr_daogroup.png',
        bankCode: '970407',
        accountNumber: '8888383999',
        accountName: 'CONG TY CO PHAN DAOGROUP',
        amount: order.totalAmount,
        transferContent: content,
        status: 'pending',
        logs: [],
      });
    } else {
      setCurrentOrder(null);
      setQrRequest({
        qrUrl: '/qr_daogroup.png',
        bankCode: '970407',
        accountNumber: '8888383999',
        accountName: 'CONG TY CO PHAN DAOGROUP',
        amount: 0,
        transferContent: 'HP [Mã_HS] [Tên_HS]',
        status: 'pending',
        logs: [],
      });
    }
    setQrVisible(true);
  };

  const showDetailModal = (record: any, type: string) => {
    setDetailType(type === 'tuition' ? 'student' : 'teacher');
    setDetailTitle(`${record.code} - ${record.name}`);
    setDetailItems(record.items || []);
    setDetailSessions(record.sessions || []);

    setDetailAuditLogs(record.auditLogs || []);

    setDetailVisible(true);
  };

  const showReceipt = (order: any) => {
    setReceiptOrder(order);
    setReceiptVisible(true);
  };

  const printReceipt = () => {
    if (!receiptOrder) return;
    const popup = window.open('', '_blank', 'width=800,height=900');
    if (!popup) {
      message.error('Trình duyệt đang chặn cửa sổ in phiếu thu');
      return;
    }
    popup.document.write(`
      <html><head><title>${receiptOrder.receiptCode}</title>
      <style>body{font-family:Arial;padding:40px;color:#111}h1{text-align:center}.row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #ddd}.amount{font-size:22px;font-weight:700}.footer{margin-top:60px;display:flex;justify-content:space-between;text-align:center}</style>
      </head><body>
      <h1>PHIẾU THU HỌC PHÍ</h1>
      <div class="row"><b>Mã phiếu thu</b><span>${receiptOrder.receiptCode}</span></div>
      <div class="row"><b>Học sinh</b><span>${receiptOrder.code} - ${receiptOrder.name}</span></div>
      <div class="row"><b>Đợt thu</b><span>${periodDetail.period.name}</span></div>
      <div class="row"><b>Ngày thu</b><span>${dayjs(receiptOrder.paymentDate).format('DD/MM/YYYY HH:mm')}</span></div>
      <div class="row"><b>Phương thức</b><span>${receiptOrder.paymentMethod === 'bank_transfer' ? 'Chuyển khoản' : receiptOrder.paymentMethod === 'cash' ? 'Tiền mặt' : receiptOrder.paymentMethod || '-'}</span></div>
      <div class="row amount"><b>Số tiền</b><span>${Number(receiptOrder.totalAmount).toLocaleString('vi-VN')} ₫</span></div>
      <div class="row"><b>Người thu</b><span>${receiptOrder.processedBy?.name || 'Hệ thống'}</span></div>
      <div class="footer"><div>Người nộp tiền<br/><br/><br/>(Ký, ghi rõ họ tên)</div><div>Người thu tiền<br/><br/><br/>(Ký, ghi rõ họ tên)</div></div>
      <script>window.onload=()=>window.print()</script>
      </body></html>
    `);
    popup.document.close();
  };

  if (!selectedPeriodId) {
    const filteredPeriods = periods.filter((p: any) => {
      if (periodsTypeFilter !== 'All' && p.type !== periodsTypeFilter) return false;
      const query = periodsSearch.toLowerCase().trim();
      if (!query) return true;
      return (p.name || '').toLowerCase().includes(query) || (p.month || '').toLowerCase().includes(query);
    });

    return (
      <Card 
        className="glass-panel" 
        style={cardStyle}
        title={
          <span style={{ color: 'var(--text-primary)', fontFamily: 'Outfit' }}>Danh sách đợt thanh toán</span>
        }
        extra={
          <Space>
            <Input
              placeholder="Tìm tên đợt, tháng..."
              value={periodsSearch}
              onChange={(e) => setPeriodsSearch(e.target.value)}
              style={{ width: 220 }}
              allowClear
            />
            <Select
              value={periodsTypeFilter}
              onChange={setPeriodsTypeFilter}
              style={{ width: 160 }}
              options={[
                { value: 'All', label: 'Tất cả loại đợt' },
                { value: 'tuition', label: 'Đợt thu học phí' },
                { value: 'salary', label: 'Đợt chi trả lương' },
              ]}
            />
          </Space>
        }
      >
        <Table
          dataSource={filteredPeriods}
          rowKey="id"
          loading={periodsLoading}
          pagination={{ pageSize: 15 }}
          columns={[
            {
              title: 'Tên đợt thanh toán',
              dataIndex: 'name',
              key: 'name',
              render: (v: string, r: any) => (
                <a onClick={() => setSelectedPeriodId(r.id)} style={{ color: '#818cf8', fontWeight: 600, fontSize: 14 }}>
                  {v}
                </a>
              )
            },
            {
              title: 'Loại đợt',
              dataIndex: 'type',
              key: 'type',
              width: 140,
              render: (v: string) => (
                <Tag color={v === 'tuition' ? 'blue' : 'orange'}>
                  {v === 'tuition' ? 'Thu Học Phí' : 'Chi Trả Lương'}
                </Tag>
              )
            },
            {
              title: 'Tháng',
              dataIndex: 'month',
              key: 'month',
              width: 110,
              render: (v: string) => <Text style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{v}</Text>
            },
            {
              title: 'Ngày chốt',
              key: 'range',
              width: 150,
              render: (_, r: any) => {
                const end = dayjs(r.endDate).format('DD/MM/YYYY');
                return <Text type="secondary">{end}</Text>;
              }
            },
            {
              title: 'Tổng tiền',
              dataIndex: 'totalExpected',
              key: 'totalExpected',
              align: 'right' as const,
              render: (v: number) => <Text style={{ color: '#38bdf8', fontWeight: 600 }}>{v.toLocaleString('vi-VN')} ₫</Text>
            },
            {
              title: 'Đã hoàn tất',
              dataIndex: 'totalPaid',
              key: 'totalPaid',
              align: 'right' as const,
              render: (v: number, r: any) => (
                <Text style={{ color: '#10b981', fontWeight: 600 }}>
                  {v.toLocaleString('vi-VN')} ₫ ({r.totalExpected > 0 ? Math.round((v / r.totalExpected) * 100) : 0}%)
                </Text>
              )
            },
            {
              title: 'Trạng thái',
              key: 'status',
              width: 140,
              render: (_, r: any) => {
                const isCompleted = r.totalOrders > 0 && r.paidOrders === r.totalOrders;
                if (r.status === 'Closed') {
                  return <Tag color="default" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><LockOutlined /> Đã khóa</Tag>;
                }
                if (isCompleted) {
                  return <Tag color="green" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><CheckCircleOutlined /> Hoàn thành</Tag>;
                }
                return (
                  <Tag color="blue" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <UnlockOutlined /> {r.type === 'tuition' ? 'Đang thu' : 'Đang chi trả'}
                  </Tag>
                );
              }
            },
            {
              title: 'Thao tác',
              key: 'action',
              width: 220,
              align: 'center' as const,
              render: (_, r: any) => (
                <Space size="small">
                  <Button type="link" onClick={() => setSelectedPeriodId(r.id)} style={{ color: '#38bdf8' }}>Chi tiết</Button>
                  <Button type="link" onClick={() => handleTogglePeriodStatus(r)} style={{ color: r.status === 'Active' ? '#f59e0b' : '#10b981' }}>
                    {r.status === 'Active' ? 'Khóa' : 'Mở khóa'}
                  </Button>
                  <Popconfirm
                    title="Xóa đợt thanh toán?"
                    description="Không thể hoàn tác!"
                    onConfirm={() => handleDeletePeriod(r.id)}
                    okText="Xóa"
                    cancelText="Hủy"
                    okButtonProps={{ danger: true }}
                  >
                    <Button type="link" danger>Xóa</Button>
                  </Popconfirm>
                </Space>
              )
            }
          ]}
        />
      </Card>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Button
          icon={<ArrowLeftOutlined />}
          onClick={() => { setSelectedPeriodId(null); setPeriodDetail(null); }}
          style={{ background: 'var(--bg-tertiary)', border: 'none', color: 'var(--text-primary)' }}
        >
          Quay lại danh sách
        </Button>
        <Space>
          {periodDetail?.period && (
            <>
              {(() => {
                const isCompleted = periodDetail.orders.length > 0 && periodDetail.orders.every((o: any) => o.status === 'Paid');
                if (periodDetail.period.status === 'Closed') {
                  return <Tag color="default" style={{ padding: '4px 12px', fontSize: 13 }}><LockOutlined /> Đã khóa</Tag>;
                }
                if (isCompleted) {
                  return <Tag color="green" style={{ padding: '4px 12px', fontSize: 13 }}><CheckCircleOutlined /> Hoàn thành</Tag>;
                }
                return (
                  <Tag color="blue" style={{ padding: '4px 12px', fontSize: 13 }}>
                    <UnlockOutlined /> {periodDetail.period.type === 'tuition' ? 'Đang thu' : 'Đang chi trả'}
                  </Tag>
                );
              })()}
              <Button
                icon={periodDetail.period.status === 'Active' ? <LockOutlined /> : <UnlockOutlined />}
                onClick={() => handleTogglePeriodStatus(periodDetail.period)}
                style={{ borderColor: 'var(--card-border)', background: 'transparent', color: 'var(--text-primary)' }}
              >
                {periodDetail.period.status === 'Active' ? 'Khóa đợt' : 'Mở khóa đợt'}
              </Button>
              {periodDetail.period.type === 'tuition' && (
                <Button
                  icon={<QrcodeOutlined />}
                  onClick={() => showTuitionQr()}
                  style={{ background: 'rgba(124,58,237,0.15)', borderColor: 'rgba(124,58,237,0.4)', color: '#a78bfa' }}
                >
                  Xem QR Techcombank
                </Button>
              )}
            </>
          )}
          <Button
            icon={<DownloadOutlined />}
            onClick={() => {
              if (!periodDetail) return;
              const isTuition = periodDetail.period.type === 'tuition';
              if (isTuition) {
                exportCSV(
                  periodDetail.orders,
                  `${periodDetail.period.name}.csv`,
                  ['Mã HS', 'Họ tên', 'SĐT', 'Tổng học phí (₫)', 'Thực thu (₫)', 'Trạng thái', 'Ngày thu', 'Ghi chú'],
                  ['code', 'name', 'mobile', 'totalAmount', 'paidAmount', 'status', 'paymentDate', 'note']
                );
              } else {
                const mappedOrders = periodDetail.orders.map((o: any) => {
                  const net = o.totalAmount || 0;
                  const gross = Math.round(net / 0.9);
                  const tax = Math.round((net * 0.1) / 0.9);
                  const netPaid = o.status === 'Paid' ? (o.paidAmount || 0) : 0;
                  return {
                    ...o,
                    gross,
                    tax,
                    net,
                    netPaid,
                  };
                });
                exportCSV(
                  mappedOrders,
                  `${periodDetail.period.name}.csv`,
                  ['Mã GV', 'Họ tên', 'SĐT', 'Loại', 'Tổng lương (Gross) (₫)', 'Thuế TNCN (10%) (₫)', 'Thực nhận (Net) (₫)', 'Thực chi (Thực trả) (₫)', 'Trạng thái', 'Ngày chi', 'Ghi chú'],
                  ['code', 'name', 'mobile', 'type', 'gross', 'tax', 'net', 'netPaid', 'status', 'paymentDate', 'note']
                );
              }
            }}
            style={{ background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981' }}
          >
            Xuất file báo cáo
          </Button>
        </Space>
      </div>

      {periodDetailLoading ? (
        <div style={{ textAlign: 'center', padding: '60px' }}><Spin size="large" /></div>
      ) : (
        periodDetail && (
          <div>
            <Row gutter={16} style={{ marginBottom: 20 }}>
              <Col xs={12} md={6}>
                <Card className="glass-panel" style={{ ...cardStyle, textAlign: 'center' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginBottom: 4 }}>
                    {periodDetail.period.type === 'tuition' ? 'Tổng số học viên' : 'Tổng số giáo viên'}
                  </div>
                  <div style={{ color: '#6366f1', fontSize: 24, fontWeight: 700 }}>{periodDetail.orders.length}</div>
                </Card>
              </Col>
              <Col xs={12} md={6}>
                <Card className="glass-panel" style={{ ...cardStyle, textAlign: 'center' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginBottom: 4 }}>
                    {periodDetail.period.type === 'tuition' ? 'Tổng tiền trong kỳ' : 'Tổng lương Gross'}
                  </div>
                  <div style={{ color: '#38bdf8', fontSize: 20, fontWeight: 700 }}>
                    {(() => {
                      const total = periodDetail.orders.reduce((sum: number, o: any) => sum + (periodDetail.period.type === 'salary' ? o.totalAmount / 0.9 : o.totalAmount), 0);
                      return `${Math.round(total).toLocaleString('vi-VN')} ₫`;
                    })()}
                  </div>
                </Card>
              </Col>
              <Col xs={12} md={6}>
                <Card className="glass-panel" style={{ ...cardStyle, textAlign: 'center' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginBottom: 4 }}>
                    {periodDetail.period.type === 'tuition' ? 'Đã thu tiền' : 'Đã chi trả (Thực trả)'}
                  </div>
                  <div style={{ color: '#10b981', fontSize: 20, fontWeight: 700 }}>
                    {(() => {
                      const total = periodDetail.orders.reduce((sum: number, o: any) => sum + o.paidAmount, 0);
                      return `${total.toLocaleString('vi-VN')} ₫`;
                    })()}
                  </div>
                </Card>
              </Col>
              <Col xs={12} md={6}>
                <Card className="glass-panel" style={{ ...cardStyle, textAlign: 'center' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginBottom: 4 }}>
                    {periodDetail.period.type === 'tuition' ? 'Chưa thu' : 'Chưa chi (Cần chi)'}
                  </div>
                  <div style={{ color: '#f87171', fontSize: 20, fontWeight: 700 }}>
                    {(() => {
                      const total = periodDetail.orders.reduce((sum: number, o: any) => sum + Math.max(0, o.totalAmount - o.paidAmount), 0);
                      return `${total.toLocaleString('vi-VN')} ₫`;
                    })()}
                  </div>
                </Card>
              </Col>
            </Row>

            {(periodDetail.period.auditLogs || []).length > 0 && (
              <Card className="glass-panel" style={{ ...cardStyle, marginBottom: 20 }} title="Nhật ký chốt đợt">
                {(periodDetail.period.auditLogs || []).map((log: any) => (
                  <div key={log.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--card-border)' }}>
                    <Tag color={log.event === 'PERIOD_CLOSED' ? 'default' : log.event === 'PERIOD_REOPENED' ? 'blue' : 'green'}>
                      {log.event === 'PERIOD_CLOSED' ? 'Khóa đợt' : log.event === 'PERIOD_REOPENED' ? 'Mở lại đợt' : 'Tạo đợt'}
                    </Tag>
                    <Text style={{ color: 'var(--text-secondary)' }}>
                      {log.actor?.name || 'Hệ thống'} · {dayjs(log.createdAt).format('DD/MM/YYYY HH:mm:ss')}
                    </Text>
                  </div>
                ))}
              </Card>
            )}

            <Card
              className="glass-panel"
              style={cardStyle}
              title={
                <div style={{ color: 'var(--text-primary)' }}>
                  <span style={{ fontFamily: 'Outfit' }}>{periodDetail.period.name}</span>
                  <span style={{ fontSize: 13, color: 'var(--text-muted)', marginLeft: 12 }}>
                    (Tháng {periodDetail.period.month} - Từ: {dayjs(periodDetail.period.startDate).format('DD/MM/YYYY')} đến {dayjs(periodDetail.period.endDate).format('DD/MM/YYYY')})
                  </span>
                </div>
              }
              extra={
                <Space>
                  <Input
                    placeholder="Tìm mã, tên..."
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    style={{ width: 180 }}
                    allowClear
                  />
                  <Select
                    value={ordersFilter}
                    onChange={setOrdersFilter}
                    style={{ width: 150 }}
                    options={[
                      { value: 'All', label: 'Tất cả trạng thái' },
                      { value: 'Paid', label: 'Đã hoàn tất' },
                      { value: 'Unpaid', label: 'Chưa hoàn tất' },
                    ]}
                  />
                  {periodDetail.period.type === 'tuition' && (
                    <Select
                      value={paymentMethodFilter}
                      onChange={setPaymentMethodFilter}
                      style={{ width: 180 }}
                      options={[
                        { value: 'All', label: 'Tất cả phương thức' },
                        { value: 'claimed', label: 'PH đã báo nộp' },
                        { value: 'bank_transfer', label: 'Chuyển khoản' },
                        { value: 'cash', label: 'Tiền mặt' },
                      ]}
                    />
                  )}
                </Space>
              }
            >
              {canBulkCollect && selectedOrders.length > 0 && (
                <div
                  data-testid="bulk-collect-bar"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 14px', marginBottom: 12, borderRadius: 8, background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.35)' }}
                >
                  <Text style={{ color: 'var(--text-primary)' }}>
                    Đã chọn <b>{selectedOrders.length}</b> học sinh · Tổng <b style={{ color: '#10b981' }}>{selectedTotal.toLocaleString('vi-VN')} ₫</b>
                  </Text>
                  <Space>
                    <Button onClick={() => setSelectedOrderIds([])}>Bỏ chọn</Button>
                    <Button
                      type="primary"
                      icon={<DollarOutlined />}
                      onClick={openBulkCollect}
                      style={{ background: 'linear-gradient(135deg, #10b981, #059669)', border: 'none' }}
                    >
                      Thu hàng loạt ({selectedOrders.length})
                    </Button>
                  </Space>
                </div>
              )}
              <Table
                className="bulk-collect-table"
                dataSource={filteredOrders}
                rowSelection={canBulkCollect ? {
                  selectedRowKeys: selectedOrderIds,
                  preserveSelectedRowKeys: true,
                  onChange: (keys) => setSelectedOrderIds(keys as string[]),
                  getCheckboxProps: (r: any) => ({ disabled: !isOrderSelectable(r) }),
                  columnWidth: 48,
                  fixed: true,
                  columnTitle: (
                    <Tooltip title={`Chọn tất cả ${selectableOrders.length} học sinh chưa thu (theo bộ lọc, mọi trang)`}>
                      <Checkbox
                        aria-label="Chọn tất cả học sinh chưa thu"
                        disabled={selectableOrders.length === 0}
                        checked={selectableOrders.length > 0 && selectedOrders.length === selectableOrders.length}
                        indeterminate={selectedOrders.length > 0 && selectedOrders.length < selectableOrders.length}
                        onChange={(e) => setSelectedOrderIds(e.target.checked ? selectableOrders.map((o: any) => o.id) : [])}
                      />
                    </Tooltip>
                  ),
                } : undefined}
                rowKey="id"
                pagination={{ pageSize: 15 }}
                size="small"
                scroll={{ x: 'max-content' }}
                columns={[
                  {
                    title: periodDetail.period.type === 'tuition' ? 'Mã HS' : 'Mã GV',
                    dataIndex: 'code',
                    key: 'code',
                    width: 110,
                    fixed: 'left' as const,
                    render: (v: string) => <Text style={{ color: '#818cf8', fontWeight: 600 }}>{v}</Text>
                  },
                  {
                    title: 'Họ tên',
                    dataIndex: 'name',
                    key: 'name',
                    width: 220,
                    fixed: 'left' as const,
                    render: (v: string, r: any) => (
                      <div>
                        <Text style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{v}</Text>
                        {r.nickName && <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 6 }}>({r.nickName})</span>}
                      </div>
                    )
                  },
                  { title: 'SĐT', dataIndex: 'mobile', key: 'mobile', width: 130, render: (v: string) => <Text type="secondary">{v}</Text> },
                  ...(periodDetail.period.type === 'tuition' ? [
                    {
                      title: 'Tổng số tiền',
                      dataIndex: 'totalAmount',
                      key: 'totalAmount',
                      width: 150,
                      align: 'right' as const,
                      render: (v: number) => <Text style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{v.toLocaleString('vi-VN')} ₫</Text>
                    }
                  ] : [
                    {
                      title: 'Tổng lương (Gross)',
                      dataIndex: 'totalAmount',
                      key: 'totalAmount',
                      width: 150,
                      align: 'right' as const,
                      render: (v: number) => {
                        const gross = Math.round(v / 0.9);
                        return <Text style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{gross.toLocaleString('vi-VN')} ₫</Text>;
                      }
                    },
                    {
                      title: 'Thuế TNCN (10%)',
                      key: 'taxAmount',
                      width: 130,
                      align: 'right' as const,
                      render: (_: any, r: any) => {
                        const tax = Math.round((r.totalAmount * 0.1) / 0.9);
                        return <Text type="secondary">-{tax.toLocaleString('vi-VN')} ₫</Text>;
                      }
                    },
                    {
                      title: 'Thực nhận (Net)',
                      key: 'netAmount',
                      width: 150,
                      align: 'right' as const,
                      render: (_: any, r: any) => <Text strong style={{ color: '#f59e0b' }}>{r.totalAmount.toLocaleString('vi-VN')} ₫</Text>
                    }
                  ]),
                  {
                    title: periodDetail.period.type === 'tuition' ? 'Đã thu' : 'Đã chi (Thực trả)',
                    dataIndex: 'paidAmount',
                    key: 'paidAmount',
                    width: 150,
                    align: 'right' as const,
                    render: (v: number) => {
                      return <Text style={{ color: v > 0 ? '#10b981' : 'var(--text-muted)' }}>{v.toLocaleString('vi-VN')} ₫</Text>;
                    }
                  },
                  {
                    title: 'Trạng thái',
                    dataIndex: 'status',
                    key: 'status',
                    width: 140,
                    align: 'center' as const,
                    render: (v: string, r: any) => {
                      if (v === 'Paid') {
                        return (
                          <Tag color="green" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <CheckCircleOutlined /> Thành công
                          </Tag>
                        );
                      }
                      if (r.paymentRequest?.claimedAt) {
                        return (
                          <Tag color="gold" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <ClockCircleOutlined /> PH đã báo nộp
                          </Tag>
                        );
                      }
                      return (
                        <Tag color="red" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <CloseCircleOutlined /> {periodDetail.period.type === 'tuition' ? 'Chờ thanh toán' : 'Chờ chi trả'}
                        </Tag>
                      );
                    }
                  },
                  {
                    title: 'Thời gian PH xác nhận',
                    key: 'claimedAt',
                    width: 180,
                    render: (_, r: any) => {
                      const claimed = r.paymentRequest?.claimedAt;
                      return claimed ? (
                        <Text style={{ color: '#fbbf24', fontWeight: 500 }}>
                          {dayjs(claimed).format('DD/MM/YYYY HH:mm')}
                        </Text>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>—</span>
                      );
                    }
                  },
                  {
                    title: 'Thời gian duyệt/đối soát',
                    key: 'paymentDate',
                    width: 180,
                    render: (_, r: any) => {
                      const paid = r.status === 'Paid' ? r.paymentDate : null;
                      return paid ? (
                        <Text style={{ color: '#10b981', fontWeight: 600 }}>
                          {dayjs(paid).format('DD/MM/YYYY HH:mm')}
                        </Text>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>—</span>
                      );
                    }
                  },
                  {
                    title: 'Phiếu thu',
                    dataIndex: 'receiptCode',
                    key: 'receiptCode',
                    width: 150,
                    render: (v: string) => v ? <Text copyable>{v}</Text> : <Text type="secondary">—</Text>
                  },
                  {
                    title: 'Xử lý thanh toán',
                    key: 'paymentMeta',
                    width: 180,
                    render: (_, r: any) => r.status === 'Paid' ? (
                      <div>
                        <Text style={{ color: 'var(--text-primary)' }}>{r.processedBy?.name || 'Hệ thống'}</Text>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {r.paymentRequest ? (
                            <span style={{ color: '#10b981', fontWeight: 600 }}>Đối soát tự động</span>
                          ) : (
                            r.paymentMethod === 'bank_transfer' ? 'Chuyển khoản' : r.paymentMethod === 'cash' ? 'Tiền mặt' : r.paymentMethod || '—'
                          )}
                        </div>
                      </div>
                    ) : <Text type="secondary">—</Text>
                  },
                  {
                    title: 'Ghi chú',
                    dataIndex: 'note',
                    key: 'note',
                    width: 180,
                    ellipsis: true,
                    render: (v: string) => <Text type="secondary">{v || '—'}</Text>
                  },
                  {
                    title: 'Thao tác',
                    key: 'action',
                    width: 360,
                    align: 'center' as const,
                    render: (_, r: any) => {
                      const isClosed = periodDetail.period.status === 'Closed';
                      return (
                        <Space size="small">
                          <Button type="link" size="small" onClick={() => showDetailModal(r, periodDetail.period.type)} style={{ color: '#38bdf8' }}>Chi tiết</Button>
                          {periodDetail.period.type === 'tuition' && (
                            <Button type="link" size="small" icon={<QrcodeOutlined />} onClick={() => showTuitionQr(r)} style={{ color: '#a78bfa', padding: 0 }}>
                              Xem QR
                            </Button>
                          )}
                          {periodDetail.period.type === 'tuition' && r.status === 'Paid' && r.receiptCode && (
                            <Button type="link" size="small" icon={<PrinterOutlined />} onClick={() => showReceipt(r)} style={{ color: '#10b981', padding: 0 }}>
                              Phiếu thu
                            </Button>
                          )}
                          {!isClosed && (
                            <>
                              {r.status === 'Paid' ? (
                                <Button type="link" danger size="small" onClick={() => openCancelPayment(r)} style={{ padding: 0 }}>Hủy xác nhận</Button>
                              ) : (
                                <>
                                  <Popconfirm
                                    title="Xác nhận thanh toán?"
                                    onConfirm={() => handleConfirmFullPayment(r, periodDetail.period.type)}
                                    okText="Đồng ý"
                                    cancelText="Hủy"
                                  >
                                    <Button type="primary" size="small" style={{ background: 'linear-gradient(135deg, #10b981, #059669)', border: 'none', borderRadius: 4 }}>Xác nhận đủ</Button>
                                  </Popconfirm>
                                  <Button type="link" size="small" onClick={() => openEditPayment(r)} style={{ color: '#f59e0b', padding: 0 }}>Cập nhật</Button>
                                </>
                              )}
                              <Popconfirm
                                title="Loại bỏ đơn hàng?"
                                onConfirm={() => handleRemoveOrder(r.id, periodDetail.period.type)}
                                okText="Xóa đơn"
                                cancelText="Hủy"
                                okButtonProps={{ danger: true }}
                              >
                                <Button type="link" danger size="small"><DeleteOutlined /></Button>
                              </Popconfirm>
                            </>
                          )}
                        </Space>
                      );
                    }
                  }
                ]}
              />
            </Card>

            <Modal
              title={<span style={{ color: 'var(--text-primary)', fontFamily: 'Outfit', fontSize: 17 }}>Xác nhận thu hàng loạt</span>}
              open={bulkVisible}
              onOk={submitBulkCollect}
              onCancel={() => { if (!bulkSubmitting) setBulkVisible(false); }}
              okText={`Xác nhận thu ${selectedOrders.length} học sinh`}
              cancelText="Hủy"
              confirmLoading={bulkSubmitting}
              mask={{ closable: false }}
              width={620}
              destroyOnHidden
            >
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 12 }}
                title={<span>Xác nhận đã thu <b>đủ</b> học phí của <b>{selectedOrders.length}</b> học sinh, tổng <b>{selectedTotal.toLocaleString('vi-VN')} ₫</b>. Mỗi học sinh sẽ được tạo phiếu thu riêng.</span>}
              />
              <Form form={bulkForm} layout="vertical">
                <Row gutter={12}>
                  <Col span={14}>
                    <Form.Item name="method" label="Phương thức thanh toán" rules={[{ required: true }]}>
                      <Select
                        options={[
                          { value: 'auto', label: 'Tự động (PH đã báo nộp → Chuyển khoản, còn lại → Tiền mặt)' },
                          { value: 'cash', label: 'Tất cả: Tiền mặt' },
                          { value: 'bank_transfer', label: 'Tất cả: Chuyển khoản' },
                        ]}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={10}>
                    <Form.Item name="paymentDate" label="Ngày thu" rules={[{ required: true, message: 'Chọn ngày thu' }]}>
                      <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={(d) => d && d.isAfter(dayjs(), 'day')} allowClear={false} />
                    </Form.Item>
                  </Col>
                </Row>
                <Form.Item name="note" label="Ghi chú (không bắt buộc)">
                  <Input placeholder="VD: Thu tiền mặt tại lớp" maxLength={255} />
                </Form.Item>
                <Form.Item noStyle shouldUpdate={(a, b) => a.method !== b.method}>
                  {({ getFieldValue }) => {
                    const mode = getFieldValue('method') || 'auto';
                    return (
                      <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--card-border)', borderRadius: 6 }}>
                        {selectedOrders.map((o: any) => (
                          <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 10px', borderBottom: '1px solid var(--card-border)' }}>
                            <span><Text style={{ color: '#818cf8', fontWeight: 600 }}>{o.code}</Text> <Text>{o.name}</Text></span>
                            <span style={{ whiteSpace: 'nowrap' }}>
                              <Tag color={bulkMethodFor(o, mode) === 'bank_transfer' ? 'blue' : 'green'}>
                                {bulkMethodFor(o, mode) === 'bank_transfer' ? 'Chuyển khoản' : 'Tiền mặt'}
                              </Tag>
                              <Text strong>{Number(o.totalAmount || 0).toLocaleString('vi-VN')} ₫</Text>
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  }}
                </Form.Item>
              </Form>
            </Modal>

            <Modal
              title={<span style={{ color: 'var(--text-primary)', fontFamily: 'Outfit', fontSize: 17 }}>Cập nhật giao dịch</span>}
              open={isPaymentModalVisible}
              onOk={saveEditPayment}
              onCancel={() => setIsPaymentModalVisible(false)}
              okText="Lưu thông tin"
              cancelText="Hủy"
              width={450}
            >
              <Form form={paymentForm} layout="vertical" style={{ padding: '10px 0' }}>
                <Form.Item name="status" label="Trạng thái giao dịch" rules={[{ required: true }]}>
                  <Select>
                    <Select.Option value="Paid">Đã thanh toán (Thành công)</Select.Option>
                    <Select.Option value="Unpaid">Chưa thanh toán (Chờ giao dịch)</Select.Option>
                  </Select>
                </Form.Item>
                <Form.Item noStyle shouldUpdate={(prev, curr) => prev.status !== curr.status}>
                  {({ getFieldValue }) => {
                    const isPaid = getFieldValue('status') === 'Paid';
                    if (!isPaid) return null;
                    return (
                      <Row gutter={12}>
                        <Col span={24}>
                          <Form.Item name="paymentMethod" label="Phương thức thanh toán" rules={[{ required: true, message: 'Chọn phương thức thanh toán' }]}>
                            <Select options={[
                              { value: 'cash', label: 'Tiền mặt' },
                              { value: 'bank_transfer', label: 'Chuyển khoản' },
                              { value: 'other', label: 'Khác' },
                            ]} />
                          </Form.Item>
                          <Form.Item name="paymentDate" label="Ngày giao dịch">
                            <DatePicker showTime format="DD/MM/YYYY HH:mm" style={{ width: '100%' }} />
                          </Form.Item>
                        </Col>
                      </Row>
                    );
                  }}
                </Form.Item>
                <Form.Item name="note" label="Ghi chú">
                  <Input.TextArea rows={3} />
                </Form.Item>
              </Form>
            </Modal>

            <Modal
              title="Hủy xác nhận thanh toán"
              open={cancelVisible}
              onOk={handleRevertPayment}
              onCancel={() => setCancelVisible(false)}
              okText="Xác nhận hủy"
              cancelText="Không"
              okButtonProps={{ danger: true }}
            >
              <Form form={cancelForm} layout="vertical">
                <Form.Item name="reason" label="Lý do hủy" rules={[{ required: true, message: 'Nhập lý do hủy xác nhận thanh toán' }]}>
                  <Input.TextArea rows={3} />
                </Form.Item>
              </Form>
            </Modal>

            <Modal
              title="Phiếu thu học phí"
              open={receiptVisible}
              onCancel={() => setReceiptVisible(false)}
              footer={[
                <Button key="close" onClick={() => setReceiptVisible(false)}>Đóng</Button>,
                <Button key="print" type="primary" icon={<PrinterOutlined />} onClick={printReceipt}>In / Lưu PDF</Button>,
              ]}
            >
              {receiptOrder && (
                <div style={{ display: 'grid', gap: 10 }}>
                  <Text strong style={{ fontSize: 18, textAlign: 'center', color: 'var(--text-primary)' }}>PHIẾU THU HỌC PHÍ</Text>
                  <div><Text type="secondary">Mã phiếu:</Text> <Text copyable>{receiptOrder.receiptCode}</Text></div>
                  <div><Text type="secondary">Học sinh:</Text> <Text>{receiptOrder.code} - {receiptOrder.name}</Text></div>
                  <div><Text type="secondary">Đợt thu:</Text> <Text>{periodDetail?.period?.name}</Text></div>
                  <div><Text type="secondary">Ngày thu:</Text> <Text>{dayjs(receiptOrder.paymentDate).format('DD/MM/YYYY HH:mm')}</Text></div>
                  <div><Text type="secondary">Phương thức:</Text> <Text>{receiptOrder.paymentMethod === 'bank_transfer' ? 'Chuyển khoản' : receiptOrder.paymentMethod === 'cash' ? 'Tiền mặt' : receiptOrder.paymentMethod || '—'}</Text></div>
                  <div><Text type="secondary">Người thu:</Text> <Text>{receiptOrder.processedBy?.name || 'Hệ thống'}</Text></div>
                  <div><Text type="secondary">Số tiền:</Text> <Text strong style={{ color: '#10b981', fontSize: 18 }}>{Number(receiptOrder.totalAmount).toLocaleString('vi-VN')} ₫</Text></div>
                </div>
              )}
            </Modal>

            <Modal
              title="Mã QR Chuyển Khoản Techcombank"
              open={qrVisible}
              onCancel={() => setQrVisible(false)}
              footer={[
                <Button
                  key="copySyntax"
                  icon={<CopyOutlined />}
                  onClick={() => {
                    const syntax = qrRequest?.transferContent || (currentOrder ? `HP ${currentOrder.code} ${currentOrder.name}` : 'DAOHP');
                    navigator.clipboard.writeText(syntax);
                    message.success(`Đã sao chép nội dung CK: "${syntax}"`);
                  }}
                >
                  Sao chép cú pháp CK
                </Button>,
                <Button
                  key="copyAll"
                  icon={<CopyOutlined />}
                  onClick={() => {
                    const amountStr = (Number(qrRequest?.amount || currentOrder?.totalAmount || 0)).toLocaleString('vi-VN');
                    const syntax = qrRequest?.transferContent || (currentOrder ? `HP ${currentOrder.code} ${currentOrder.name}` : 'DAOHP');
                    const fullInfo = `NGÂN HÀNG: Techcombank\nSỐ TÀI KHOẢN: 8888383999\nCHỦ TÀI KHOẢN: CONG TY CO PHAN DAOGROUP\nSỐ TIỀN: ${amountStr} đ\nNỘI DUNG CK: ${syntax}`;
                    navigator.clipboard.writeText(fullInfo);
                    message.success('Đã sao chép thông tin chuyển khoản gửi Zalo!');
                  }}
                >
                  Sao chép gửi Zalo
                </Button>,
                <Button key="close" type="primary" onClick={() => setQrVisible(false)}>Đóng</Button>
              ]}
            >
              {qrRequest && (
                <div style={{ textAlign: 'center' }}>
                  <img src="/qr_daogroup.png" alt="QR Chuyển khoản Techcombank DAOGROUP" style={{ width: '100%', maxWidth: 280, borderRadius: 8, border: '1px solid var(--card-border)' }} />
                  <div style={{ marginTop: 12, color: 'var(--text-secondary)' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>CONG TY CO PHAN DAOGROUP</div>
                    <div>Techcombank - STK: <Text copyable={{ text: '8888383999' }} style={{ fontWeight: 600 }}>8888383999</Text></div>
                    {Number(qrRequest.amount) > 0 && (
                      <div style={{ fontWeight: 700, color: '#10b981', fontSize: 18, marginTop: 4 }}>
                        {Number(qrRequest.amount).toLocaleString('vi-VN')} ₫
                      </div>
                    )}
                    <div>Nội dung: <Text copyable={{ text: qrRequest.transferContent }} style={{ color: '#a78bfa', fontWeight: 600 }}>{qrRequest.transferContent}</Text></div>
                    <div style={{ marginTop: 8 }}>
                      <Tag color={currentOrder?.status === 'Paid' ? 'green' : (currentOrder?.paymentRequest?.claimedAt ? 'gold' : 'blue')}>
                        {currentOrder?.status === 'Paid' ? 'Đã thu học phí' : (currentOrder?.paymentRequest?.claimedAt ? 'PH đã báo nộp (Chờ duyệt)' : 'Chờ phụ huynh chuyển khoản')}
                      </Tag>
                    </div>
                    {(qrRequest.logs || []).length > 0 && (
                      <div style={{ marginTop: 14, textAlign: 'left' }}>
                        <Text strong style={{ color: 'var(--text-primary)' }}>Nhật ký thanh toán</Text>
                        {[...qrRequest.logs].sort((a: any, b: any) => dayjs(a.createdAt).valueOf() - dayjs(b.createdAt).valueOf()).map((log: any) => (
                          <div key={log.id} style={{ marginTop: 8, padding: 8, borderRadius: 6, background: 'var(--bg-tertiary)' }}>
                            <Tag color={log.status === 'success' ? 'green' : 'gold'}>{log.status}</Tag>
                            <Text style={{ color: 'var(--text-secondary)' }}>{log.message}</Text>
                            <div style={{ marginTop: 2, fontSize: 11, color: 'var(--text-muted)' }}>{dayjs(log.createdAt).format('DD/MM/YYYY HH:mm:ss')} · {log.source}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </Modal>

            <Modal
              title={
                <div style={{ color: 'var(--text-primary)', fontSize: 18, fontFamily: 'Outfit' }}>
                  {detailType === 'student' ? 'Chi Tiết Học Phí' : 'Chi Tiết Lương'} — {detailTitle}
                </div>
              }
              open={detailVisible}
              onCancel={() => setDetailVisible(false)}
              footer={[<Button key="close" type="primary" onClick={() => setDetailVisible(false)}>Đóng</Button>]}
              width={750}
              styles={{ body: { background: 'var(--bg-secondary)', color: 'var(--text-primary)' } }}
            >
              {(() => {
                const getDisplayItems = () => {
                  if (detailSessions && detailSessions.length > 0) {
                    const grouped = new Map<string, any>();
                    for (const s of detailSessions) {
                      const key = detailType === 'student'
                        ? `${s.classId}_${s.rate}`
                        : `${s.classId}_${s.rate}_${s.role || 'teacher'}`;
                      if (!grouped.has(key)) {
                        grouped.set(key, {
                          classId: s.classId,
                          className: s.className,
                          rate: s.rate,
                          sessionsCount: 0,
                          totalAmount: 0,
                          role: s.role,
                        });
                      }
                      const item = grouped.get(key);
                      if (detailType === 'student') {
                        if (s.isPresent) {
                          item.sessionsCount += 1;
                        }
                      } else {
                        item.sessionsCount += 1;
                      }
                      item.totalAmount += s.amount;
                    }
                    return Array.from(grouped.values());
                  }
                  return detailItems.filter((item) => Number(item.rate) > 0);
                };
                const displayItems = getDisplayItems();

                return (
                  <Table
                    dataSource={displayItems}
                    rowKey={(r, index) => `${r.classId}_${r.rate}_${r.role || ''}_${index}`}
                    pagination={false}
                    size="small"
                    columns={[
                      {
                        title: 'Lớp học',
                        dataIndex: 'className',
                        key: 'className',
                        render: (v, r: any) => {
                          const baseName = v?.replace(/\(Buổi .*?\)/, '').trim() || v;
                          if (detailType === 'teacher' && r.role === 'assistant') {
                            return `${baseName} (Trợ giảng)`;
                          }
                          return baseName;
                        }
                      },
                      { title: detailType === 'student' ? 'Số buổi có mặt' : 'Số buổi dạy', dataIndex: 'sessionsCount', key: 'sessionsCount', align: 'center' },
                      { title: 'Đơn giá', dataIndex: 'rate', key: 'rate', align: 'right', render: (v) => `${Number(v).toLocaleString('vi-VN')} ₫` },
                      { title: 'Tổng cộng', dataIndex: 'totalAmount', key: 'totalAmount', align: 'right', render: (v) => `${Number(v).toLocaleString('vi-VN')} ₫` }
                    ]}
                    expandable={{
                      defaultExpandAllRows: true,
                  expandedRowRender: (record) => {
                    const classSessions = detailSessions.filter(
                      (s: any) =>
                        s.classId === record.classId &&
                        Number(s.rate) === Number(record.rate),
                    );
                    return (
                      <div style={{ padding: '8px 16px', background: 'var(--bg-tertiary)', borderRadius: 8, margin: '4px 0' }}>
                        <div style={{ fontWeight: 600, marginBottom: 8, color: 'var(--text-secondary)', fontSize: 11, letterSpacing: '0.5px' }}>
                          CHI TIẾT TỪNG BUỔI HỌC & ĐIỂM DANH:
                        </div>
                        <Table
                          dataSource={classSessions}
                          rowKey="id"
                          pagination={false}
                          size="small"
                          bordered
                          columns={[
                            {
                              title: 'Ngày học',
                              dataIndex: 'date',
                              key: 'date',
                              render: (d) => dayjs(d).format('DD/MM/YYYY')
                            },
                            {
                              title: 'Thời gian',
                              key: 'time',
                              render: (_, s) => `${s.startTime || ''} - ${s.endTime || ''}`
                            },
                            {
                              title: 'Trạng thái',
                              key: 'status',
                              align: 'center',
                              render: (_, s) => {
                                if (detailType === 'teacher') {
                                  return <Tag color="blue">{s.role === 'teacher' ? 'Giáo viên chính' : 'Trợ giảng'}</Tag>;
                                }
                                return s.isPresent 
                                  ? <Tag color="green">Có mặt</Tag> 
                                  : <Tag color="red">Vắng mặt {s.reason ? `(${s.reason})` : ''}</Tag>;
                              }
                            },
                            {
                              title: 'Đơn giá',
                              dataIndex: 'rate',
                              key: 'rate',
                              align: 'right',
                              render: (v) => `${Number(v).toLocaleString('vi-VN')} ₫`
                            },
                            {
                              title: 'Thành tiền',
                              dataIndex: 'amount',
                              key: 'amount',
                              align: 'right',
                              render: (v) => <Text strong style={{ color: v > 0 ? '#10b981' : 'var(--text-muted)' }}>{Number(v).toLocaleString('vi-VN')} ₫</Text>
                            }
                          ]}
                        />
                      </div>
                    );
                  }
                }}
              />
                );
              })()}
              {detailAuditLogs.length > 0 && (
                <div style={{ marginTop: 18 }}>
                  <Text strong style={{ color: 'var(--text-primary)' }}>Nhật ký kế toán</Text>
                  {detailAuditLogs.map((log: any) => (
                    <div key={log.id} style={{ marginTop: 8, padding: 10, borderRadius: 8, background: 'var(--bg-tertiary)' }}>
                      <Tag color={log.event === 'PAYMENT_CONFIRMED' ? 'green' : 'red'}>
                        {log.event === 'PAYMENT_CONFIRMED' ? 'Xác nhận thanh toán' : 'Hủy xác nhận'}
                      </Tag>
                      <Text style={{ color: 'var(--text-secondary)' }}>
                        {log.actor?.name || 'Hệ thống'} · {dayjs(log.createdAt).format('DD/MM/YYYY HH:mm:ss')}
                      </Text>
                      {log.metadata?.reason && (
                        <div style={{ marginTop: 4, color: 'var(--text-secondary)' }}>Lý do: {log.metadata.reason}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Modal>

          </div>
        )
      )}
    </div>
  );
};
