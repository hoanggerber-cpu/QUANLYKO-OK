import { useState, useEffect, useRef } from 'react';
import { Product, Order, Customer, OrderType } from './types';
import { StorageManager, supabase } from './lib/storage';
import { mirrorDesktopLedger } from './lib/localImageArchive';
import Login from './components/Login';
import PasswordRecovery from './components/PasswordRecovery';
import SalesManager from './components/SalesManager';
import DebtManager from './components/DebtManager';
import PublicTracking from './components/PublicTracking';
import TemporaryBillManager from './components/TemporaryBillManager';
import {
  ShieldCheck,
  TrendingUp,
  Boxes,
  Users2,
  Database,
  Coins,
  LogOut,
  User,
  Menu,
  X,
  AlertTriangle,
  Copy,
  Check
} from 'lucide-react';

// Security: owner-only access. Legacy anonymous grants must never be suggested from the UI.

export default function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  useEffect(() => {
    if (!isLoggedIn) return;
    const mirror = () => void mirrorDesktopLedger().catch(error => console.error('Native recovery snapshot failed', error));
    mirror();
    const timer = window.setInterval(mirror, 5000);
    window.addEventListener('supabase_sync_success', mirror);
    return () => { window.clearInterval(timer); window.removeEventListener('supabase_sync_success', mirror); };
  }, [isLoggedIn]);
  const [passwordSetupMode, setPasswordSetupMode] = useState(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    return ['recovery', 'invite'].includes(fragment.get('type') || '') || fragment.has('error_code');
  });
  const [user, setUser] = useState('');
  const [activeSection, setActiveSection] = useState<string>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [trackingId, setTrackingId] = useState<string | null>(null);

  // Core records state
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);

  // Status flags
  const [isSupabaseOnline, setIsSupabaseOnline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [allSyncBusy, setAllSyncBusy] = useState(false);
  const syncBusyRef = useRef(false);
  const syncAllPending = async (manual = false) => {
    if (syncBusyRef.current || StorageManager.isRestoreProtectionActive()) return;
    syncBusyRef.current = true;
    if (manual) setAllSyncBusy(true);
    try {
      const count = await StorageManager.drainOrderQueue();
      setPendingSyncCount(count);
      if (manual) {
        if (count) setRefreshNotice(count + ' đơn chưa đồng bộ. Dữ liệu vẫn được giữ trên máy.');
        else await refreshCloudSnapshot();
      }
    } catch (error) {
      setRefreshNotice('Chưa xác nhận đồng bộ. Dữ liệu chờ vẫn được giữ.');
      console.error(error);
    } finally { syncBusyRef.current = false; setAllSyncBusy(false); }
  };
  useEffect(() => {
    if (!isLoggedIn || trackingId) return;
    const retry = () => { if (document.visibilityState === 'visible') void syncAllPending(); };
    const timer = window.setInterval(retry, 30000);
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', retry);
    retry();
    return () => { window.clearInterval(timer); window.removeEventListener('online', retry); document.removeEventListener('visibilitychange', retry); };
  }, [isLoggedIn, trackingId]);
  const [legacyFinanceTick, setLegacyFinanceTick] = useState(0);
  const [legacyFinanceSyncing, setLegacyFinanceSyncing] = useState(false);
  // A Safari tab can remain open for days. Never refresh while an editor is active.
  const refreshInFlight = useRef(false);
  const lastRefreshAt = useRef(0);
  const [refreshNotice, setRefreshNotice] = useState('');
  const isEditing = () => {
    const active = document.activeElement;
    return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement || (active instanceof HTMLElement && active.isContentEditable);
  };
  const refreshCloudSnapshot = async () => {
    if (refreshInFlight.current || isEditing() || StorageManager.isRestoreProtectionActive()) return;
    refreshInFlight.current = true;
    try {
      const online = await StorageManager.checkSupabaseConnection();
      setIsSupabaseOnline(online);
      if (!online) { setRefreshNotice('Mất kết nối Supabase. Kiểm tra mạng trước khi ghi đơn.'); return; }
      await StorageManager.syncAllDataFromSupabase();
      setProducts(StorageManager.getProducts());
      setOrders(StorageManager.getOrders());
      lastRefreshAt.current = Date.now();
      setRefreshNotice('');
    } catch (error) {
      console.error('Long-lived tab refresh failed:', error);
      setRefreshNotice('Chưa thể đồng bộ dữ liệu mới. Hãy kiểm tra kết nối.');
    } finally {
      refreshInFlight.current = false;
    }
  };
  useEffect(() => {
    if (!isLoggedIn || trackingId) return;
    const onReturn = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastRefreshAt.current < 60_000) return;
      if (isEditing()) {
        setRefreshNotice('Có dữ liệu mới cần kiểm tra. Lưu xong nội dung đang nhập rồi bấm Đồng bộ.');
        return;
      }
      void refreshCloudSnapshot();
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('online', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('online', onReturn);
    };
  }, [isLoggedIn, trackingId]);

  useEffect(() => {
    const onFinanceChange = () => setLegacyFinanceTick(v => v+1);
    window.addEventListener('legacy_finance_status', onFinanceChange);
    return () => window.removeEventListener('legacy_finance_status', onFinanceChange);
  }, []);


  useEffect(() => {
    const handleSyncSuccess = () => {
      setProducts(StorageManager.getProducts());
      setOrders(StorageManager.getOrders());
    };
    window.addEventListener('supabase_sync_success', handleSyncSuccess);
    return () => {
      window.removeEventListener('supabase_sync_success', handleSyncSuccess);
    };
  }, []);

  // Parse tracking link on initial load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const idFromQuery = params.get('tracking_id') || params.get('tracking') || params.get('id');
    if (idFromQuery) {
      setTrackingId(idFromQuery);
      return;
    }
    const path = window.location.pathname;
    const hash = window.location.hash;
    const cleanPath = path.endsWith('/') ? path.slice(0, -1) : path;
    const cleanHash = hash.endsWith('/') ? hash.slice(0, -1) : hash;
    const match = cleanPath.match(/\/(?:tracking|cong-no|c)\/([^\/\?\#]+)/i) || 
                  cleanHash.match(/\/(?:tracking|cong-no|c)\/([^\/\?\#]+)/i);
    if (match) {
      setTrackingId(match[1]);
    }
  }, []);

  // Restore only the verified owner session; never trust local UI state as authorization.
  useEffect(() => {
    let active = true;
    const restore = async () => {
      const { data, error } = await supabase.auth.getUser();
      if (!active || passwordSetupMode) return;
      if (!error && data.user?.email?.toLowerCase() === 'hoangkenlee@gmail.com') {
        setUser('hoanguyen');
        setIsLoggedIn(true);
      } else {
        setUser('');
        setIsLoggedIn(false);
        if (data.user) await supabase.auth.signOut();
      }
    };
    void restore().catch(err => console.error('Owner auth restore failed:', err));
    const { data: listener } = supabase.auth.onAuthStateChange(event => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') { setPasswordSetupMode(true); setIsLoggedIn(false); }
      if (event === 'SIGNED_OUT') { setIsLoggedIn(false); setUser(''); setIsSupabaseOnline(false); }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [passwordSetupMode]);

  // 1. Check database/storage state on boot
  useEffect(() => {
    async function initData() {
      try {
        await StorageManager.initializeBackupAssets();
        await StorageManager.pendingOrders();
        if (StorageManager.isRestoreProtectionActive()) {
          setIsSupabaseOnline(false);
          setProducts(StorageManager.getProducts());
          setOrders(StorageManager.getOrders());
          return;
        }
        const isOnline = await StorageManager.checkSupabaseConnection();
        setIsSupabaseOnline(isOnline);

        if (isOnline) {
          await StorageManager.syncAllDataFromSupabase();
        }

        // Load products and orders
        const fetchedProducts = StorageManager.getProducts();
        const fetchedOrders = StorageManager.getOrders();

        setProducts(fetchedProducts);
        setOrders(fetchedOrders);
      } catch (err) {
        console.error('Lỗi khi thiết lập ứng dụng:', err);
      } finally {
        setLoading(false);
      }
    }
    if (isLoggedIn) void initData();
  }, [isLoggedIn]);

  // Derive customer records without mutating persisted data.
  useEffect(() => {
    setCustomers(StorageManager.getCustomers());
  }, [orders, products]);

  // 3. Listen to Realtime updates from Supabase to auto-sync cross-device actions
  useEffect(() => {
    if (isLoggedIn && isSupabaseOnline) {
      let dirty = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let disposed = false;
      const schedule = () => {
        dirty = true;
        if (disposed || timer !== undefined) return;
        timer = setTimeout(async () => {
          timer = undefined;
          if (disposed || !dirty) return;
          if (refreshInFlight.current || isEditing() || document.visibilityState !== 'visible' || StorageManager.isRestoreProtectionActive()) {
            schedule();
            return;
          }
          dirty = false;
          await refreshCloudSnapshot();
          if (dirty) schedule();
        }, 1500);
      };
      const channel = supabase.channel('db_realtime_changes')
        .on('postgres_changes', { event: '*', schema: 'public' }, schedule)
        .subscribe();
      return () => {
        disposed = true;
        if (timer !== undefined) clearTimeout(timer);
        void supabase.removeChannel(channel);
      };
    }
  }, [isLoggedIn, isSupabaseOnline]);

  // Auth logins
  const handleLoginSuccess = (adminUser: string) => {
    setUser(adminUser);
    setIsLoggedIn(true);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setIsLoggedIn(false);
    setUser('');
    setIsSupabaseOnline(false);
  };

  // --- ACTIONS ---
  const handleAddOrder = async (newOrder: Omit<Order, 'id' | 'orderCode'> & { createdAt?: string }) => {
    try {
      await StorageManager.addOrder(newOrder);
      void syncAllPending();
      // Reload orders and products (since products stock changes)
      setOrders(StorageManager.getOrders());
      setProducts(StorageManager.getProducts());
    } catch (error) {
      alert("Lỗi: Không thể tạo đơn hàng mới, vui lòng kiểm tra lại cấu hình hoặc dữ liệu kết nối!");
      throw error;
    }
  };

  const handleRecordPayment = async (customerName: string, type: OrderType, amount: number, paymentMethod: string) => {
    try {
      await StorageManager.recordCustomerPayment(customerName, type, amount, paymentMethod);
      // Reload orders
      setOrders(StorageManager.getOrders());
    } catch (error) {
      alert("Lỗi: Không thể ghi nhận giao dịch thu tiền vào hệ thống!");
      throw error;
    }
  };

  const handleUndoPayment = async (paymentId: string, customerName: string, type: OrderType) => {
    try {
      await StorageManager.deletePaymentAndRecalculate(paymentId, customerName, type);
      // Reload ordersafter rollback
      setOrders(StorageManager.getOrders());
    } catch (error) {
      alert("Lỗi: Không thể hủy giao dịch thu tiền!");
      throw error;
    }
  };

  const handleRecordOrderPayment = async (orderId: string, amount: number) => {
    try {
      await StorageManager.updateOrderPayment(orderId, amount);
      setOrders(StorageManager.getOrders());
    } catch (error) {
      alert("Lỗi: Không thể lưu hóa đơn thanh toán vào hệ thống!");
      throw error;
    }
  };

  const handleUpdateOrder = async (id: string, updatedFields: Partial<Order>) => {
    try {
      await StorageManager.updateOrder(id, updatedFields);
      setOrders(StorageManager.getOrders());
      setProducts(StorageManager.getProducts());
    } catch (error) {
      alert("Lỗi: Không thể lưu đơn hàng vào hệ thống, vui lòng thử lại!");
    }
  };

  const handleDeleteOrder = async (id: string) => {
    try {
      await StorageManager.deleteOrder(id);
      setOrders(StorageManager.getOrders());
      setProducts(StorageManager.getProducts());
    } catch (error) {
      throw error;
    }
  };

  const handleUpdateCustomer = async (oldName: string, type: OrderType, newName: string, newTotalSpent?: number, newTotalPaid?: number, newPinCode?: string | null) => {
    try {
      await StorageManager.updateCustomer(oldName, type, newName, newTotalSpent, newTotalPaid, newPinCode);
      setOrders(StorageManager.getOrders());
      setProducts(StorageManager.getProducts());
    } catch (error) {
      alert("Lỗi: Không thể lưu khách hàng vào hệ thống!");
    }
  };

  const handleDeleteCustomer = async (customerName: string, type: OrderType) => {
    try {
      await StorageManager.deleteCustomer(customerName, type);
      setOrders(StorageManager.getOrders());
      setProducts(StorageManager.getProducts());
    } catch (error) {
      alert("Lỗi: Không thể xóa khách hàng khỏi hệ thống!");
    }
  };


  let pendingLegacyFinance: ReturnType<typeof StorageManager.getPendingLegacyReceipt> = null;
  let pendingLegacyFinanceError = '';
  try { pendingLegacyFinance = StorageManager.getPendingLegacyReceipt(); }
  catch (error) { pendingLegacyFinanceError = error instanceof Error ? error.message : String(error); }
  void legacyFinanceTick;

  const retryLegacyFinance = async () => {
    if (legacyFinanceSyncing) return;
    setLegacyFinanceSyncing(true);
    try {
      const result = await StorageManager.synchronizePendingLegacyReceipt();
      if (!result) throw new Error('Không còn khoản thu đang chờ.');
      setOrders(StorageManager.getOrders());
      setProducts(StorageManager.getProducts());
      setLegacyFinanceTick(v => v+1);
    } catch (error) {
      alert('Chưa xác nhận đồng bộ khoản thu. KHÔNG nhập lại khoản tiền đó. '+
        (error instanceof Error ? error.message : String(error)));
    } finally { setLegacyFinanceSyncing(false); }
  };

  const petOrders = orders.filter(order => order.type === 'dtf');
  const petCustomers = customers.filter(customer => customer.type === 'dtf');

  if (trackingId) {
    return <PublicTracking trackingId={trackingId} />;
  }

  if (passwordSetupMode) {
    return <PasswordRecovery onComplete={() => setPasswordSetupMode(false)} />;
  }

  if (!isLoggedIn) {
    return <Login onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex font-sans selection:bg-blue-600 selection:text-white">
      {refreshNotice && (
        <div role="status" className="fixed top-2 right-2 z-[100] max-w-sm rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 shadow-lg">
          <p>{refreshNotice}</p>
          <button type="button" onClick={() => void refreshCloudSnapshot()} className="mt-2 rounded bg-amber-900 px-3 py-1 text-white">Đồng bộ khi đã lưu xong</button>
        </div>
      )}
      {/* 1. Left Sidebar Navigation (Static & Fixed Desktop Menu) */}
      <aside className={`w-64 bg-slate-900 border-r border-slate-800 text-slate-300 flex flex-col fixed inset-y-0 left-0 z-50 transition-transform md:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        {/* Core Branding Portal */}
        <div className="p-6 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-blue-600 rounded-xl flex items-center justify-center text-white font-black shadow-md shadow-blue-500/10">
              <Boxes className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-white font-bold leading-none tracking-tight">Xưởng In PET</h2>
              <span className="text-[10px] text-slate-500 font-mono">Quản Trị Admin Portal</span>
            </div>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="md:hidden text-slate-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sidebar Navigation Items */}
        <nav className="flex-1 px-4 py-6 space-y-1.5 overflow-y-auto">
          <button onClick={() => { setActiveSection('overview'); setSidebarOpen(false); }} className={`w-full flex items-center gap-3.5 px-4 py-3 rounded-xl text-sm font-semibold transition-colors ${activeSection === 'overview' ? 'bg-blue-600 text-white' : 'hover:bg-slate-800/60 text-slate-400'}`}><ShieldCheck className="w-4.5 h-4.5" /><span>Tổng quan</span></button>
          <button onClick={() => { setActiveSection('temporary'); setSidebarOpen(false); }} className={`w-full flex items-center gap-3.5 px-4 py-3 rounded-xl text-sm font-semibold transition-colors ${activeSection === 'temporary' ? 'bg-blue-600 text-white' : 'hover:bg-slate-800/60 text-slate-400'}`}><Copy className="w-4.5 h-4.5" /><span>Bill tạm</span></button>


          <button
            onClick={() => { setActiveSection('sales'); setSidebarOpen(false); }}
            className={`w-full flex items-center gap-3.5 px-4 py-3 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
              activeSection === 'sales'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/10'
                : 'hover:bg-slate-800/60 text-slate-400 hover:text-slate-200'
            }`}
          >
            <TrendingUp className="w-4.5 h-4.5" />
            <span>Quản lý In PET</span>
          </button>



          <button
            onClick={() => { setActiveSection('debts'); setSidebarOpen(false); }}
            className={`w-full flex items-center gap-3.5 px-4 py-3 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
              activeSection === 'debts'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/10'
                : 'hover:bg-slate-800/60 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Coins className="w-4.5 h-4.5" />
            <span>Khách hàng In PET</span>
          </button>
        </nav>

        {/* Current Database Connection indicator */}
        <div className="p-4 border-t border-slate-800 bg-slate-950/40 text-[11px] font-medium flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-3.5 h-3.5 text-blue-400" />
            <span className="text-slate-400">Trạng thái CSDL:</span>
          </div>
          <button type="button" disabled={allSyncBusy} onClick={() => void syncAllPending(true)} className="rounded-lg bg-blue-600 text-white py-2 disabled:opacity-50">
            {allSyncBusy ? 'Đang đồng bộ...' : 'ĐỒNG BỘ TẤT CẢ'}
          </button>
          {pendingSyncCount > 0 && <span className="text-amber-400">{pendingSyncCount} đơn đang chờ đồng bộ</span>}
          {isSupabaseOnline ? (
            <span className="text-emerald-450 font-bold flex items-center gap-1.2 font-mono">
              <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-ping"></span>
              🟢 Supabase Connected
            </span>
          ) : (
            <span className="text-amber-400 font-bold flex items-center gap-1.2 font-mono" title="Tự động đồng bộ cục bộ và đưa về Offline-First do Supabase chưa cấu hình bảng">
              <span className="w-2 h-2 rounded-full bg-amber-500 inline-block"></span>
              🟠 Local Backup Mode
            </span>
          )}
        </div>

        {/* User Account summary */}
        <div className="p-4.5 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-300 font-bold border border-slate-700">
              AD
            </div>
            <div>
              <p className="font-semibold text-slate-200">{user}</p>
              <span className="text-[10px] text-slate-500 font-mono">Quản trị viên</span>
            </div>
          </div>
          <button
            onClick={handleLogout}
            title="Đăng xuất"
            className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* 2. Main Content Board */}
      <div className="flex-1 md:ml-64 flex flex-col min-h-screen">
        {(pendingLegacyFinance || pendingLegacyFinanceError) && (
          <div role="alert" className="p-3 bg-amber-50 border-b border-amber-400 text-amber-900 text-sm font-semibold flex flex-wrap items-center gap-3">
            <span>{pendingLegacyFinanceError ||
              `Khoản thu ${pendingLegacyFinance?.amount.toLocaleString('vi-VN')}đ của ${pendingLegacyFinance?.customerName} CHƯA ĐỒNG BỘ. Công nợ chính thức chưa bị trừ. Không nhập lại trên máy khác.`}</span>
            {!pendingLegacyFinanceError && (
              <button type="button" disabled={legacyFinanceSyncing}
                onClick={() => { void retryLegacyFinance(); }}
                className="bg-amber-800 text-white rounded-lg px-3 py-2 disabled:opacity-50">
                {legacyFinanceSyncing ? 'Đang đối soát...' : 'Đồng bộ khoản thu'}
              </button>
            )}
          </div>
        )}
        {/* Dynamic header navigation representing responsive layout toggles */}
        <header className="h-16 bg-white border-b border-slate-100 flex items-center justify-between px-6 sticky top-0 z-40">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="md:hidden p-2 hover:bg-slate-100 rounded-xl text-slate-600 block cursor-pointer"
            >
              <Menu className="w-5.5 h-5.5" />
            </button>
            <h3 className="text-sm font-bold text-slate-800 font-mono capitalize tracking-wide">
              {activeSection === 'overview' ? 'Tổng quan In PET' : activeSection === 'temporary' ? 'Bill tạm In PET' : activeSection === 'sales' ? 'Giao dịch In PET' : 'Quản lý khách hàng In PET'}
            </h3>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <div className="hidden sm:flex items-center gap-2 bg-slate-100 px-3 py-1.5 rounded-lg text-slate-600 font-semibold font-mono">
              <User className="w-3.5 h-3.5 text-blue-600" />
              <span>{user}@xuongin.local</span>
            </div>
          </div>
        </header>

        {/* Component Panels rendering depending on selection flow */}
        <main className="flex-1 p-6 md:p-8 overflow-y-auto max-w-7xl w-full mx-auto">
          {loading ? (
            <div className="h-96 flex items-center justify-center">
              <div className="flex flex-col items-center gap-3">
                <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
                <span className="text-xs font-mono text-slate-400">Khởi động bảng điều khiển...</span>
              </div>
            </div>
          ) : (
            <>
              {activeSection === 'overview' && (() => {
                const total = petOrders.reduce((sum, o) => sum + (Number(o.totalPrice) || 0), 0);
                const paid = petOrders.reduce((sum, o) => sum + (Number(o.paidAmount) || 0), 0);
                const debt = petOrders.reduce((sum, o) => sum + (Number(o.debtAmount) || 0), 0);
                const money = (n: number) => n.toLocaleString('vi-VN') + ' đ';
                return <div className="space-y-6">
                  <div className="bg-slate-900 text-white p-6 rounded-2xl"><h1 className="text-2xl font-bold">Hệ Thống Tổng Quan</h1><p className="text-sm text-slate-400 mt-2">Doanh thu, công nợ và hoạt động in PET DTF</p></div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    <div className="bg-white rounded-2xl border p-6"><p className="text-slate-500 text-sm">Tổng doanh thu PET</p><p className="text-2xl font-bold mt-2">{money(total)}</p></div>
                    <div className="bg-white rounded-2xl border p-6"><p className="text-slate-500 text-sm">Đã thu</p><p className="text-2xl font-bold mt-2 text-emerald-700">{money(paid)}</p></div>
                    <div className="bg-white rounded-2xl border p-6"><p className="text-slate-500 text-sm">Công nợ PET</p><p className="text-2xl font-bold mt-2 text-rose-700">{money(debt)}</p></div>
                    <div className="bg-white rounded-2xl border p-6"><p className="text-slate-500 text-sm">Số đơn PET</p><p className="text-2xl font-bold mt-2">{petOrders.length}</p></div>
                    <div className="bg-white rounded-2xl border p-6"><p className="text-slate-500 text-sm">Khách hàng PET</p><p className="text-2xl font-bold mt-2">{petCustomers.length}</p></div>
                  </div>
                  <div className="flex gap-3 flex-wrap"><button onClick={() => setActiveSection('sales')} className="bg-blue-600 text-white px-5 py-3 rounded-xl font-semibold">Quản lý đơn in PET</button><button onClick={() => setActiveSection('temporary')} className="bg-slate-800 text-white px-5 py-3 rounded-xl font-semibold">Bill tạm</button><button onClick={() => setActiveSection('debts')} className="bg-white border px-5 py-3 rounded-xl font-semibold">Công nợ khách PET</button></div>
                </div>;
              })()}
              {activeSection === 'temporary' && <TemporaryBillManager />}
              {activeSection === 'sales' && (
                <SalesManager 
                  orders={petOrders} 
                  products={products} 
                  onAddOrder={handleAddOrder} 
                  onUpdateOrder={handleUpdateOrder}
                  onDeleteOrder={handleDeleteOrder}
                />
              )}
              {activeSection === 'debts' && (
                <DebtManager 
                  customers={petCustomers} 
                  orders={petOrders} 
                  onRecordPayment={handleRecordPayment} 
                  onUndoPayment={handleUndoPayment}
                  onRecordOrderPayment={handleRecordOrderPayment}
                  onUpdateCustomer={handleUpdateCustomer}
                  onDeleteCustomer={handleDeleteCustomer}
                  onUpdateOrder={handleUpdateOrder}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
