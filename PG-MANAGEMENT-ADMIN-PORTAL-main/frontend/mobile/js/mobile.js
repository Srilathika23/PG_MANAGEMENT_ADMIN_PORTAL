/* ==========================================================================
   PLEASANT HOMES — Mobile Portal JavaScript Controller
   ========================================================================== */

let activeTab = 'home';
let currentView = 'home';
let activePropertyId = 'all';

let cachedTenants = [];
let cachedRooms = [];
let cachedProperties = [];

// Check session on boot
if (window.Auth) {
  window.Auth.checkSession();
}

document.addEventListener('DOMContentLoaded', async () => {
  showLoader();
  
  // Hydrate header and sidebar dynamically
  await hydrateMobileComponents();
  
  // Show home view panel with transitions
  const homePanel = document.getElementById('view-home');
  if (homePanel) {
    homePanel.classList.remove('hidden');
    homePanel.classList.add('active-panel');
  }
  
  // Highlight active home link in sidebar drawer once components are hydrated
  setTimeout(() => {
    document.querySelectorAll('.sidebar-link').forEach(link => {
      const onclickStr = link.getAttribute('onclick') || '';
      if (onclickStr.includes("switchTab('home')")) {
        link.classList.add('active-sidebar-link');
      }
    });
  }, 250);
  
  // Initialize Active Property State from existing AppState
  if (window.AppState) {
    activePropertyId = window.AppState.getActivePropertyId() || 'all';
  }
  
  // Setup Property Selector Dropdown options
  await initMobilePropertySelector();
  
  // Sync Profile info on header and profile views
  syncProfileInfo();
  
  // Fetch initial dashboard statistics
  await loadDashboardData();
  
  // Listen for global propertyChanged events to keep lists updated
  window.addEventListener('propertyChanged', async (e) => {
    activePropertyId = e.detail;
    
    // Select element sync if out of phase
    const selector = document.getElementById('property-select');
    if (selector && selector.value !== activePropertyId) {
      selector.value = activePropertyId;
    }
    
    showLoader();
    if (currentView === 'home' || activeTab === 'home') {
      await loadDashboardData();
    } else if (currentView === 'rooms') {
      await loadRoomsList();
    } else if (currentView === 'tenants') {
      await loadTenantsList();
    } else if (activeTab === 'rent') {
      await loadRentList();
    } else if (activeTab === 'complaints') {
      await loadComplaintsList();
    }
    hideLoader();
  });
  
  // Populate dropdowns in modals on boot
  await prefillFormDropdowns();
  
  hideLoader();
});

/* --- Loader helper --- */
function showLoader() {
  const loader = document.getElementById('global-loader');
  if (loader) loader.classList.remove('hidden');
}

function hideLoader() {
  const loader = document.getElementById('global-loader');
  if (loader) loader.classList.add('hidden');
}

/* --- Hydrate shared header & sidebar drawer --- */
async function hydrateMobileComponents() {
  try {
    const headerContainer = document.getElementById('mobile-header-container');
    if (headerContainer) {
      const response = await fetch('/mobile/components/header.html?v=' + Date.now());
      if (response.ok) {
        headerContainer.innerHTML = await response.text();
      }
    }
    
    const sidebarContainer = document.getElementById('mobile-sidebar-container');
    if (sidebarContainer) {
      const response = await fetch('/mobile/components/sidebar.html?v=' + Date.now());
      if (response.ok) {
        sidebarContainer.innerHTML = await response.text();
      }
    }
    
    if (window.lucide) {
      window.lucide.createIcons();
    }
  } catch (error) {
    console.error('Failed to load mobile layout components:', error);
  }
}

/* --- Profile Sync --- */
function syncProfileInfo() {
  const user = window.Auth ? window.Auth.getCurrentUser() : null;
  if (!user) return;
  
  const displayName = user.name || user.full_name || user.email?.split('@')[0] || 'Admin';
  
  // Greeting text based on current hour
  const hr = new Date().getHours();
  let greet = 'Good Morning';
  if (hr >= 12 && hr < 17) greet = 'Good Afternoon';
  else if (hr >= 17 || hr < 4) greet = 'Good Evening';
  
  const greetTextEl = document.getElementById('greeting-text');
  if (greetTextEl) greetTextEl.textContent = `${greet}, 👋`;
  
  // Greeting name
  const greetingEl = document.getElementById('welcome-title');
  if (greetingEl) greetingEl.textContent = displayName;
  
  // Profile card sync
  const avatarEl = document.getElementById('admin-avatar');
  const nameEl = document.getElementById('admin-name');
  const roleEl = document.getElementById('admin-role');
  const emailEl = document.getElementById('admin-email');
  
  if (avatarEl && user.avatar) avatarEl.src = user.avatar;
  if (nameEl) nameEl.textContent = displayName;
  if (roleEl) roleEl.textContent = user.role || 'Administrator';
  if (emailEl) emailEl.textContent = user.email || 'admin@pg.com';
  
  // In Header component (it might load asynchronously, so check elements inside header)
  setTimeout(() => {
    const headerAvatar = document.getElementById('header-user-avatar');
    if (headerAvatar && user.avatar) headerAvatar.src = user.avatar;
  }, 100);
}

/* --- Property selector init --- */
async function initMobilePropertySelector() {
  const selector = document.getElementById('property-select');
  if (!selector) return;
  
  try {
    const properties = await window.apiRequest('/properties');
    cachedProperties = properties;
    
    // Clear and build options list
    selector.innerHTML = '<option value="all">All Properties</option>';
    properties.forEach(prop => {
      const opt = document.createElement('option');
      opt.value = prop.id;
      opt.textContent = prop.name;
      selector.appendChild(opt);
    });
    
    selector.value = activePropertyId;
    
    selector.addEventListener('change', (e) => {
      activePropertyId = e.target.value;
      if (window.AppState) {
        window.AppState.setActivePropertyId(activePropertyId);
      }
    });
  } catch (error) {
    console.error('Failed to query property list options:', error);
  }
}

/* --- Load dashboard statistics --- */
async function loadDashboardData() {
  try {
    // 1. Fetch dashboard summaries and property rooms lists
    const stats = await window.apiRequest(`/dashboard?propertyId=${activePropertyId}`);
    const rooms = await window.apiRequest(activePropertyId === 'all' ? '/rooms' : `/rooms?propertyId=${activePropertyId}`);
    
    // 2. Fetch live system activities from audit logs database
    let auditLogs = [];
    try {
      auditLogs = await window.apiRequest('/audit-logs');
    } catch (e) {
      console.warn("Failed to retrieve live audit logs:", e);
    }
    
    // 3. Calculate occupied and vacant room counts
    const occupiedRoomsCount = rooms.filter(r => (r.occupiedBeds || 0) > 0).length;
    const vacantRoomsCount = rooms.length - occupiedRoomsCount;

    // 4. Update the 6 overview counters
    const rEl = document.getElementById('stat-rooms');
    const orEl = document.getElementById('stat-occupied-rooms');
    const vrEl = document.getElementById('stat-vacant-rooms');
    const pEl = document.getElementById('stat-pending');
    const cEl = document.getElementById('stat-complaints-count');
    const vtEl = document.getElementById('stat-visitors-today');
    
    if (rEl) rEl.textContent = rooms.length || 0;
    if (orEl) orEl.textContent = occupiedRoomsCount || 0;
    if (vrEl) vrEl.textContent = vacantRoomsCount || 0;
    if (pEl) pEl.textContent = `₹${(stats.pendingRent || 0).toLocaleString()}`;
    if (cEl) cEl.textContent = stats.activeComplaints || 0;
    if (vtEl) vtEl.textContent = stats.visitorCount || 0;
    
    // Set revenue and radial collection gauge
    const revElements = document.querySelectorAll('#stat-revenue');
    revElements.forEach(el => {
      el.textContent = `₹${(stats.totalRevenue || 0).toLocaleString()}`;
    });
    
    // Calculate collection rate percentage
    const pending = stats.pendingRent || 0;
    const collected = stats.totalRevenue || 0;
    const invoiceTotal = collected + pending;
    const rate = invoiceTotal > 0 ? Math.round((collected / invoiceTotal) * 100) : 100;
    
    const ratePercentEl = document.getElementById('collection-rate-percentage');
    if (ratePercentEl) ratePercentEl.textContent = `${rate}%`;
    
    const circle = document.getElementById('collection-rate-circle');
    if (circle) {
      // Circumference = 2 * PI * r = 2 * 3.14159 * 32 = 201
      const offset = 201 - (rate / 100) * 201;
      circle.setAttribute('stroke-dashoffset', offset);
    }
    
    // Render Recent Activities list
    const activityList = document.getElementById('dashboard-activity-list');
    if (activityList) {
      const logs = auditLogs || [];
      if (logs.length === 0) {
        activityList.innerHTML = `
          <div class="p-4 bg-white rounded-2xl border border-slate-100 text-center text-xs text-slate-400">
            No system activities logged.
          </div>
        `;
      } else {
        activityList.innerHTML = logs.slice(0, 3).map(log => {
          const actionColors = {
            CREATE: 'bg-blue-50 text-blue-600 border-blue-100',
            UPDATE: 'bg-amber-50 text-amber-600 border-amber-100',
            DELETE: 'bg-rose-50 text-rose-600 border-rose-100',
            CHECKOUT: 'bg-purple-50 text-purple-600 border-purple-100',
            CHECKIN: 'bg-emerald-50 text-emerald-600 border-emerald-100'
          };
          const color = actionColors[log.action] || 'bg-slate-50 text-slate-600 border-slate-100';
          return `
            <div class="flex items-start justify-between gap-3 p-3 bg-white rounded-2xl border border-slate-100 shadow-sm text-xs">
              <div class="flex items-start gap-2.5 min-w-0">
                <span class="px-2 py-0.5 border text-[9px] font-black rounded-lg uppercase ${color}">${log.action}</span>
                <div class="min-w-0">
                  <p class="font-bold text-slate-800 line-clamp-1">${log.details}</p>
                  <p class="text-[9px] text-slate-400 mt-0.5">By ${log.operator || 'System'}</p>
                </div>
              </div>
              <span class="text-[9px] text-slate-400 flex-shrink-0">${log.date ? log.date.substring(5, 16) : ''}</span>
            </div>
          `;
        }).join('');
      }
    }
    
    if (window.lucide) {
      window.lucide.createIcons();
    }
  } catch (error) {
    console.error('Failed to load dashboard data:', error);
    if (window.UI) window.UI.toast('Failed to load dashboard', 'error');
  }
}

/* --- Tab Swapping (Bottom Nav) --- */
window.switchTab = async function(tabId) {
  if (tabId === activeTab) return;
  
  showLoader();
  
  // Close any active views
  document.querySelectorAll('.view-panel').forEach(panel => {
    panel.classList.add('hidden');
    panel.classList.remove('active-panel');
  });
  
  // Show target panel
  const targetPanel = document.getElementById(`view-${tabId}`);
  if (targetPanel) {
    targetPanel.classList.remove('hidden');
    targetPanel.offsetHeight; // Force browser reflow to trigger CSS transition
    targetPanel.classList.add('active-panel');
  }
  
  // Update bottom navigation bar styles
  document.querySelectorAll('.bottom-nav-item').forEach(btn => {
    btn.classList.remove('active-tab');
  });
  const activeBtn = document.getElementById(`tab-nav-${tabId}`);
  if (activeBtn) {
    activeBtn.classList.add('active-tab');
  }
  
  // Highlight active item in side navigation drawer
  document.querySelectorAll('.sidebar-link').forEach(link => {
    const onclickStr = link.getAttribute('onclick') || '';
    if (onclickStr.includes(`switchTab('${tabId}')`)) {
      link.classList.add('active-sidebar-link');
    } else {
      link.classList.remove('active-sidebar-link');
    }
  });
  
  activeTab = tabId;
  currentView = tabId;
  
  // Fetch tab-specific lists dynamically
  if (tabId === 'home') {
    await loadDashboardData();
  } else if (tabId === 'rent') {
    await loadRentList();
  } else if (tabId === 'complaints') {
    await loadComplaintsList();
  } else if (tabId === 'profile') {
    syncProfileInfo();
  }
  
  hideLoader();
};

/* --- Slide-out View Swapping --- */
window.switchView = async function(viewId) {
  showLoader();
  
  // Hide all panels
  document.querySelectorAll('.view-panel').forEach(panel => {
    panel.classList.add('hidden');
    panel.classList.remove('active-panel');
  });
  
  // Show target view panel
  const targetPanel = document.getElementById(`view-${viewId}`);
  if (targetPanel) {
    targetPanel.classList.remove('hidden');
    targetPanel.offsetHeight; // Force browser reflow to trigger CSS transition
    targetPanel.classList.add('active-panel');
  }
  
  currentView = viewId;
  
  // Load specific view data
  if (viewId === 'properties') {
    await loadPropertiesList();
  } else if (viewId === 'rooms') {
    await loadRoomsList();
  } else if (viewId === 'tenants') {
    await loadTenantsList();
  } else if (viewId === 'staff') {
    await loadStaffList();
  } else if (viewId === 'notices') {
    await loadNoticesList();
  } else if (viewId === 'visitors') {
    await loadVisitorsList();
  } else if (viewId === 'logs') {
    await loadAuditLogs();
  }
  
  // Reset tab selection styling in bottom nav if it's not a tab
  if (!['home', 'rent', 'complaints', 'profile'].includes(viewId)) {
    document.querySelectorAll('.bottom-nav-item').forEach(btn => {
      btn.classList.remove('active-tab');
    });
  }
  
  // Highlight active item in side navigation drawer
  document.querySelectorAll('.sidebar-link').forEach(link => {
    const onclickStr = link.getAttribute('onclick') || '';
    if (onclickStr.includes(`switchView('${viewId}')`)) {
      link.classList.add('active-sidebar-link');
    } else {
      link.classList.remove('active-sidebar-link');
    }
  });
  
  hideLoader();
};

/* --- Drawer Sidebar toggle --- */
window.toggleSidebarDrawer = function() {
  const drawer = document.getElementById('mobile-sidebar-container');
  if (drawer) {
    drawer.classList.toggle('active-drawer');
  }
};

window.closeSidebarDrawer = function(e) {
  const container = document.getElementById('mobile-sidebar-container');
  if (container && (e.target === container || e.currentTarget === container)) {
    container.classList.remove('active-drawer');
  }
};

/* --- Modal management helpers --- */
window.openModal = function(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.remove('hidden');
  }
};

window.closeModal = function(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.add('hidden');
  }
};

/* --- Prefill form selector selections --- */
async function prefillFormDropdowns() {
  try {
    // 1. Tenants dropdown pre-population (for Rent & Complaints Forms)
    const tenantsList = await window.apiRequest('/tenants');
    cachedTenants = tenantsList.filter(t => t.status === 'Active');
    
    const rentTenantSelect = document.getElementById('rent-form-tenant');
    const complaintTenantSelect = document.getElementById('complaint-form-tenant');
    const visitorTenantSelect = document.getElementById('visitor-form-tenant');
    
    const tenantOptions = '<option value="">Choose resident</option>' + cachedTenants.map(t => `
      <option value="${t.id}">${t.name} (${t.roomNumber || t.room ? 'Room ' + (t.roomNumber || t.room) : 'Unassigned'})</option>
    `).join('');
    
    if (rentTenantSelect) rentTenantSelect.innerHTML = tenantOptions;
    if (complaintTenantSelect) complaintTenantSelect.innerHTML = tenantOptions;
    if (visitorTenantSelect) visitorTenantSelect.innerHTML = tenantOptions;
    
    // 2. Property selector in Tenant registration form
    const properties = await window.apiRequest('/properties');
    const tenantPropSelect = document.getElementById('tenant-form-property');
    if (tenantPropSelect) {
      tenantPropSelect.innerHTML = '<option value="">Select Property</option>' + properties.map(p => `
        <option value="${p.id}">${p.name}</option>
      `).join('');
    }
  } catch (error) {
    console.error('Error pre-filling forms dropdown selections:', error);
  }
}

/* --- Dynamic Room unit choices list --- */
window.populateFormRooms = async function(propertyId, selectId) {
  const select = document.getElementById(selectId);
  if (!select) return;
  
  if (!propertyId) {
    select.innerHTML = '<option value="">Select Room</option>';
    return;
  }
  
  try {
    const rooms = await window.apiRequest(`/rooms?propertyId=${propertyId}`);
    // Only display rooms with vacant beds
    const vacantRooms = rooms.filter(r => (r.totalBeds - r.occupiedBeds) > 0);
    
    select.innerHTML = '<option value="">Select Room</option>' + vacantRooms.map(r => `
      <option value="${r.id}">Unit ${r.roomNumber} (${r.type} - ₹${r.price}/mo)</option>
    `).join('');
  } catch (error) {
    console.error('Failed to load room selections:', error);
  }
};

/* --- Auto-fill base rent from tenant details --- */
window.autoFillRentAmount = function(tenantId) {
  if (!tenantId) return;
  const tenant = cachedTenants.find(t => String(t.id) === String(tenantId));
  if (tenant) {
    const amountInput = document.getElementById('rent-form-amount');
    if (amountInput) amountInput.value = tenant.rentAmount || tenant.rent_amount || 0;
    
    // Set default month to current month
    const monthInput = document.getElementById('rent-form-month');
    if (monthInput && !monthInput.value) {
      monthInput.value = new Date().toISOString().substring(0, 7);
    }
  }
};

/* --- Data fetching and lists rendering controllers --- */

// 1. RENTS LIST
async function loadRentList() {
  const container = document.getElementById('rent-list-container');
  if (!container) return;
  
  const year = document.getElementById('rent-filter-year').value;
  const month = document.getElementById('rent-filter-month').value;
  const search = document.getElementById('rent-search').value.toLowerCase().trim();
  
  try {
    const monthQuery = month === 'all' ? `${year}-${new Date().toISOString().substring(5, 7)}` : `${year}-${month}`;
    const rents = await window.apiRequest(`/rents?month=${monthQuery}`);
    
    let filtered = rents;
    if (search) {
      filtered = filtered.filter(r => r.tenantName?.toLowerCase().includes(search) || r.roomNumber?.toLowerCase().includes(search));
    }
    
    // Calculate summary statistics
    let total = 0, collected = 0, pending = 0;
    filtered.forEach(r => {
      const sum = Number(r.amount || 0) + Number(r.electricityAmount || 0) + Number(r.miscAmount || 0);
      total += sum;
      if (r.status === 'Paid') collected += sum;
      else pending += sum;
    });
    
    document.getElementById('rent-summary-total').textContent = `₹${total.toLocaleString()}`;
    document.getElementById('rent-summary-collected').textContent = `₹${collected.toLocaleString()}`;
    document.getElementById('rent-summary-pending').textContent = `₹${pending.toLocaleString()}`;
    
    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="flex flex-col items-center justify-center p-8 bg-white rounded-3xl border border-slate-100/80 shadow-sm text-center">
          <div class="w-14 h-14 bg-amber-50 text-amber-500 rounded-full flex items-center justify-center mb-3">
            <i data-lucide="indian-rupee" class="w-6 h-6"></i>
          </div>
          <h4 class="font-extrabold text-slate-800 text-xs uppercase tracking-wide">No Invoices Found</h4>
          <p class="text-[10px] text-slate-400 mt-1 max-w-[200px] leading-relaxed">There are no rent records logged for this billing cycle.</p>
        </div>
      `;
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    
    container.innerHTML = filtered.map(r => {
      const totalAmount = Number(r.amount || 0) + Number(r.electricityAmount || 0) + Number(r.miscAmount || 0);
      const isPaid = r.status === 'Paid';
      const statusClass = isPaid ? 'status-badge-paid' : 'status-badge-unpaid';
      const actionButton = !isPaid ? `
        <button onclick="settleInvoiceQuick('${r.id}', ${r.amount})" class="px-2 py-1 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-lg font-bold text-[9px] cursor-pointer">
          Settle
        </button>
      ` : '';
      return `
        <div class="mobile-list-item p-3.5 flex items-center justify-between text-xs cursor-pointer">
          <div>
            <h4 class="font-extrabold text-slate-800">${r.tenantName}</h4>
            <p class="text-[10px] text-slate-400 mt-0.5">Unit ${r.roomNumber} • Period ${r.month}</p>
            <p class="text-[9px] text-slate-400 mt-1">Due: ${r.dueDate ? r.dueDate.substring(0, 10) : '—'}</p>
          </div>
          <div class="text-right space-y-1">
            <span class="font-heading text-sm font-bold text-slate-850 block">₹${totalAmount.toLocaleString()}</span>
            <div class="flex items-center gap-1.5 justify-end">
              <span class="px-2 py-0.5 border text-[9px] font-bold rounded-full ${statusClass}">${r.status}</span>
              ${actionButton}
            </div>
          </div>
        </div>
      `;
    }).join('');
    
  } catch (error) {
    console.error('Failed to query rents ledger:', error);
  }
}

window.settleInvoiceQuick = async function(invoiceId, amount) {
  if (!confirm('Mark this invoice as Paid?')) return;
  showLoader();
  try {
    const txnId = "TXN-" + Math.floor(100000 + Math.random() * 900000);
    await window.apiRequest(`/rents/${invoiceId}`, {
      method: 'PUT',
      body: JSON.stringify({
        amount,
        paymentStatus: 'paid',
        paymentMethod: 'UPI',
        transactionId: txnId,
        notes: 'Settled via mobile portal'
      })
    });
    if (window.UI) window.UI.toast('Invoice marked as Paid! ✅', 'success');
    await loadRentList();
  } catch (error) {
    console.error('Failed to settle invoice:', error);
    if (window.UI) window.UI.toast('Invoice update failed', 'error');
  }
  hideLoader();
};

// 2. COMPLAINTS LIST
async function loadComplaintsList() {
  const container = document.getElementById('complaints-list-container');
  if (!container) return;
  
  const priority = document.getElementById('complaint-filter-priority').value;
  const status = document.getElementById('complaint-filter-status').value;
  
  try {
    const complaints = await window.apiRequest('/complaints');
    
    let filtered = complaints;
    if (activePropertyId !== 'all') {
      filtered = filtered.filter(c => c.propertyId === activePropertyId);
    }
    if (priority !== 'all') {
      filtered = filtered.filter(c => c.priority === priority);
    }
    if (status !== 'all') {
      filtered = filtered.filter(c => c.status === status);
    }
    
    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="flex flex-col items-center justify-center p-8 bg-white rounded-3xl border border-slate-100/80 shadow-sm text-center">
          <div class="w-14 h-14 bg-rose-50 text-rose-500 rounded-full flex items-center justify-center mb-3">
            <i data-lucide="alert-circle" class="w-6 h-6"></i>
          </div>
          <h4 class="font-extrabold text-slate-800 text-xs uppercase tracking-wide">No Complaints Registered</h4>
          <p class="text-[10px] text-slate-400 mt-1 max-w-[200px] leading-relaxed">Everything is running smoothly! No issues have been reported.</p>
          <button class="mt-4 px-3 py-1.5 bg-rose-50 text-rose-600 rounded-xl text-[10px] font-extrabold border border-rose-100 cursor-pointer active:scale-95 transition-transform" onclick="openModal('modal-add-complaint')">
            File New Complaint
          </button>
        </div>
      `;
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    
    container.innerHTML = filtered.map(c => {
      const isResolved = c.status === 'Resolved';
      const statusClass = isResolved ? 'status-badge-paid' : 'status-badge-unpaid';
      const priorityClass = c.priority === 'High' ? 'priority-high' : c.priority === 'Medium' ? 'priority-medium' : 'priority-low';
      
      let actionButton = '';
      if (c.status === 'Pending') {
        actionButton = `<button onclick="updateComplaintStatusQuick('${c.id}', 'In Progress')" class="px-2 py-1 bg-amber-50 text-amber-600 border border-amber-100 rounded-lg font-bold text-[9px] cursor-pointer">Investigate</button>`;
      } else if (c.status === 'In Progress') {
        actionButton = `<button onclick="updateComplaintStatusQuick('${c.id}', 'Resolved')" class="px-2 py-1 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-lg font-bold text-[9px] cursor-pointer">Resolve</button>`;
      }
      
      return `
        <div class="mobile-list-item p-4 space-y-2 text-xs cursor-pointer">
          <div class="flex items-start justify-between">
            <div>
              <h4 class="font-extrabold text-slate-800">${c.title}</h4>
              <p class="text-[10px] text-slate-400 mt-0.5">Room ${c.roomNumber || c.room || '—'} • ${c.tenantName || c.tenant || 'Unknown'}</p>
            </div>
            <span class="px-2 py-0.5 border text-[9px] font-bold rounded-full ${priorityClass}">${c.priority}</span>
          </div>
          <p class="text-slate-500 text-[11px] leading-relaxed">${c.description || 'No description provided.'}</p>
          <div class="pt-2 border-t border-slate-50 flex items-center justify-between">
            <span class="text-[9px] text-slate-400">Raised: ${c.raisedDate ? c.raisedDate.substring(0, 10) : ''}</span>
            <div class="flex items-center gap-1.5">
              <span class="px-2 py-0.5 border text-[9px] font-bold rounded-full ${statusClass}">${c.status}</span>
              ${actionButton}
            </div>
          </div>
        </div>
      `;
    }).join('');
    
  } catch (error) {
    console.error('Failed to query complaints:', error);
  }
}

window.updateComplaintStatusQuick = async function(complaintId, status) {
  showLoader();
  try {
    await window.apiRequest(`/complaints/${complaintId}`, {
      method: 'PUT',
      body: JSON.stringify({ status })
    });
    if (window.UI) window.UI.toast(`Complaint status changed to ${status}!`, 'success');
    await loadComplaintsList();
  } catch (error) {
    console.error('Failed to change status:', error);
    if (window.UI) window.UI.toast('Failed to change status', 'error');
  }
  hideLoader();
};

// 3. PROPERTIES LIST
async function loadPropertiesList() {
  const container = document.getElementById('properties-list-container');
  if (!container) return;
  
  try {
    const props = await window.apiRequest('/properties');
    container.innerHTML = props.map(p => `
      <div class="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm space-y-3 text-xs">
        <div class="flex items-center justify-between">
          <h4 class="font-heading text-sm font-extrabold text-slate-800">${p.name}</h4>
          <span class="px-2 py-0.5 bg-blue-50 border border-blue-100 text-blue-600 text-[9px] font-black rounded-lg uppercase">${p.propertyCode}</span>
        </div>
        <p class="text-slate-400 text-[10px]"><i data-lucide="map-pin" class="w-3 h-3 inline mr-1"></i>${p.address}</p>
        <div class="grid grid-cols-3 gap-2 text-center pt-2.5 border-t border-slate-50">
          <div>
            <span class="text-[8px] font-bold text-slate-450 uppercase block">Total Rooms</span>
            <span class="font-bold text-slate-800 text-xs">${p.totalRooms}</span>
          </div>
          <div>
            <span class="text-[8px] font-bold text-slate-450 uppercase block">Occupied Beds</span>
            <span class="font-bold text-emerald-600 text-xs">${p.occupiedBeds}</span>
          </div>
          <div>
            <span class="text-[8px] font-bold text-slate-450 uppercase block">Available Beds</span>
            <span class="font-bold text-blue-600 text-xs">${p.vacantBeds}</span>
          </div>
        </div>
      </div>
    `).join('');
    
    if (window.lucide) window.lucide.createIcons();
  } catch (error) {
    console.error('Error loading properties list:', error);
  }
}

// 4. ROOMS LIST
async function loadRoomsList() {
  const container = document.getElementById('rooms-list-container');
  if (!container) return;
  
  const search = document.getElementById('rooms-search').value.toLowerCase().trim();
  
  try {
    const url = activePropertyId === 'all' ? '/rooms' : `/rooms?propertyId=${activePropertyId}`;
    const rooms = await window.apiRequest(url);
    cachedRooms = rooms;
    
    let filtered = rooms;
    if (search) {
      filtered = filtered.filter(r => r.roomNumber?.toLowerCase().includes(search));
    }
    
    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="flex flex-col items-center justify-center p-8 bg-white rounded-3xl border border-slate-100/80 shadow-sm text-center">
          <div class="w-14 h-14 bg-indigo-50 text-indigo-500 rounded-full flex items-center justify-center mb-3">
            <i data-lucide="door-open" class="w-6 h-6"></i>
          </div>
          <h4 class="font-extrabold text-slate-800 text-xs uppercase tracking-wide">No Rooms Found</h4>
          <p class="text-[10px] text-slate-400 mt-1 max-w-[200px] leading-relaxed">No units match your search key or property selection.</p>
        </div>
      `;
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    
    container.innerHTML = filtered.map(r => {
      const isFull = r.occupiedBeds >= r.totalBeds;
      const badgeClass = isFull ? 'status-badge-unpaid' : (r.occupiedBeds > 0 ? 'status-badge-pending' : 'status-badge-paid');
      const label = isFull ? 'Full' : (r.occupiedBeds > 0 ? 'Partial' : 'Available');
      return `
        <div class="mobile-list-item p-3.5 flex items-center justify-between text-xs cursor-pointer room-card-item" data-room-id="${r.id}">
          <div>
            <h4 class="font-heading text-sm font-extrabold text-slate-800">Unit ${r.roomNumber}</h4>
            <p class="text-[10px] text-slate-400 mt-0.5">${r.type} • Floor ${r.floor}</p>
            <p class="text-[9px] text-slate-450 mt-1">Rent: ₹${r.price.toLocaleString()}/mo</p>
          </div>
          <div class="text-right space-y-1.5">
            <span class="px-2 py-0.5 border text-[9px] font-bold rounded-full ${badgeClass}">${label}</span>
            <span class="text-[10px] text-slate-400 block">${r.occupiedBeds} / ${r.totalBeds} Beds Taken</span>
          </div>
        </div>
      `;
    }).join('');
    
    // Attach event listeners dynamically to prevent duplicate event listener issues
    container.querySelectorAll('.room-card-item').forEach(card => {
      card.addEventListener('click', (e) => {
        const roomId = card.getAttribute('data-room-id');
        showRoomDetailsModal(roomId);
      });
    });
    
  } catch (error) {
    console.error('Error loading rooms list:', error);
  }
}

// 5. TENANTS LIST
async function loadTenantsList() {
  const container = document.getElementById('tenants-list-container');
  if (!container) return;
  
  const search = document.getElementById('tenants-search').value.toLowerCase().trim();
  
  try {
    const url = activePropertyId === 'all' ? '/tenants' : `/tenants?propertyId=${activePropertyId}`;
    const tenants = await window.apiRequest(url);
    
    let filtered = tenants;
    if (search) {
      filtered = filtered.filter(t => t.name?.toLowerCase().includes(search) || t.phone?.includes(search));
    }
    
    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="flex flex-col items-center justify-center p-8 bg-white rounded-3xl border border-slate-100/80 shadow-sm text-center">
          <div class="w-14 h-14 bg-emerald-50 text-emerald-500 rounded-full flex items-center justify-center mb-3">
            <i data-lucide="users" class="w-6 h-6"></i>
          </div>
          <h4 class="font-extrabold text-slate-800 text-xs uppercase tracking-wide">No Tenants Registered</h4>
          <p class="text-[10px] text-slate-400 mt-1 max-w-[200px] leading-relaxed">No active occupants match your search filters.</p>
          <button class="mt-4 px-3 py-1.5 bg-emerald-50 text-emerald-600 rounded-xl text-[10px] font-extrabold border border-emerald-100 cursor-pointer active:scale-95 transition-transform" onclick="openModal('modal-add-tenant')">
            Add Occupant
          </button>
        </div>
      `;
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    
    container.innerHTML = filtered.map(t => {
      const isCheckout = t.status === 'Checked Out';
      const badgeClass = isCheckout ? 'status-badge-unpaid' : 'status-badge-paid';
      return `
        <div class="mobile-list-item p-3.5 flex items-center justify-between text-xs cursor-pointer">
          <div>
            <h4 class="font-extrabold text-slate-800">${t.name}</h4>
            <p class="text-[10px] text-slate-400 mt-0.5">ID: ${t.commonId || t.common_id || '—'} • Room: ${t.roomNumber || t.room || '—'}</p>
            <p class="text-[9px] text-slate-450 mt-1"><i data-lucide="phone" class="w-2.5 h-2.5 inline mr-1"></i>${t.phone}</p>
          </div>
          <div class="text-right space-y-1">
            <span class="px-2 py-0.5 border text-[9px] font-bold rounded-full ${badgeClass}">${t.status || 'Active'}</span>
            <p class="text-[9px] text-slate-400 pt-1">In: ${t.checkInDate || t.created_at?.substring(0, 10) || '—'}</p>
          </div>
        </div>
      `;
    }).join('');
    
    if (window.lucide) window.lucide.createIcons();
  } catch (error) {
    console.error('Error loading tenants list:', error);
  }
}

// 6. STAFF LIST
async function loadStaffList() {
  const container = document.getElementById('staff-list-container');
  if (!container) return;
  
  try {
    const staff = await window.apiRequest('/staff');
    container.innerHTML = staff.map(s => {
      const isActive = s.active_status === 'Active';
      const badgeClass = isActive ? 'status-badge-paid' : 'status-badge-unpaid';
      return `
        <div class="mobile-list-item p-4 flex items-center justify-between text-xs cursor-pointer">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-full bg-slate-50 text-slate-500 border border-slate-100 flex items-center justify-center font-bold text-sm">
              ${s.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <h4 class="font-extrabold text-slate-800">${s.name}</h4>
              <p class="text-[10px] text-slate-400 mt-0.5">${s.role}</p>
              <p class="text-[9px] text-slate-450 mt-1"><i data-lucide="phone" class="w-2.5 h-2.5 inline mr-1"></i>${s.phone}</p>
            </div>
          </div>
          <span class="px-2 py-0.5 border text-[9px] font-bold rounded-full ${badgeClass}">${s.active_status}</span>
        </div>
      `;
    }).join('');
    
    if (window.lucide) window.lucide.createIcons();
  } catch (error) {
    console.error('Error loading staff list:', error);
  }
}

// 7. NOTICES LIST
async function loadNoticesList() {
  const container = document.getElementById('notices-list-container');
  if (!container) return;
  
  try {
    const notices = await window.apiRequest('/notices');
    if (notices.length === 0) {
      container.innerHTML = `
        <div class="flex flex-col items-center justify-center p-8 bg-white rounded-3xl border border-slate-100/80 shadow-sm text-center">
          <div class="w-14 h-14 bg-purple-50 text-purple-500 rounded-full flex items-center justify-center mb-3">
            <i data-lucide="megaphone" class="w-6 h-6"></i>
          </div>
          <h4 class="font-extrabold text-slate-800 text-xs uppercase tracking-wide">No Broadcast Notices</h4>
          <p class="text-[10px] text-slate-400 mt-1 max-w-[200px] leading-relaxed">No notices or info messages have been broadcasted yet.</p>
          <button class="mt-4 px-3 py-1.5 bg-purple-50 text-purple-600 rounded-xl text-[10px] font-extrabold border border-purple-100 cursor-pointer active:scale-95 transition-transform" onclick="openModal('modal-add-notice')">
            Add Notice
          </button>
        </div>
      `;
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    container.innerHTML = notices.map(n => `
      <div class="mobile-list-item p-4 space-y-2 text-xs cursor-pointer">
        <div class="flex items-start justify-between">
          <div>
            <h4 class="font-extrabold text-slate-800">${n.title}</h4>
            <p class="text-[9px] text-slate-400 mt-0.5">Audience: ${n.targetAudience} • Cat: ${n.category || 'General'}</p>
          </div>
          <span class="px-2 py-0.5 bg-blue-50 border border-blue-100 text-blue-600 text-[9px] font-bold rounded-full">${n.status || 'Active'}</span>
        </div>
        <p class="text-slate-550 leading-relaxed text-[11px]">${n.content}</p>
        <div class="pt-2 border-t border-slate-50 flex justify-between text-[9px] text-slate-400">
          <span>Date: ${n.publishDate ? n.publishDate.substring(0, 10) : ''}</span>
          <span>Reads: ${n.readCount || 0}</span>
        </div>
      </div>
    `).join('');
  } catch (error) {
    console.error('Error loading notices list:', error);
  }
}

// 8. VISITORS LIST
async function loadVisitorsList() {
  const container = document.getElementById('visitors-list-container');
  if (!container) return;
  
  try {
    const visitors = await window.apiRequest('/visitors');
    if (visitors.length === 0) {
      container.innerHTML = `
        <div class="flex flex-col items-center justify-center p-8 bg-white rounded-3xl border border-slate-100/80 shadow-sm text-center">
          <div class="w-14 h-14 bg-teal-50 text-teal-500 rounded-full flex items-center justify-center mb-3">
            <i data-lucide="book-open" class="w-6 h-6"></i>
          </div>
          <h4 class="font-extrabold text-slate-800 text-xs uppercase tracking-wide">No Visitors Logged</h4>
          <p class="text-[10px] text-slate-400 mt-1 max-w-[200px] leading-relaxed">No guest or visitor check-ins have been recorded today.</p>
          <button class="mt-4 px-3 py-1.5 bg-teal-50 text-teal-600 rounded-xl text-[10px] font-extrabold border border-teal-100 cursor-pointer active:scale-95 transition-transform" onclick="openModal('modal-visitor-entry')">
            New Visitor Entry
          </button>
        </div>
      `;
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    container.innerHTML = visitors.map(v => `
      <div class="mobile-list-item p-3.5 flex items-center justify-between text-xs cursor-pointer">
        <div>
          <h4 class="font-extrabold text-slate-800">${v.name}</h4>
          <p class="text-[10px] text-slate-400 mt-0.5">Visited: ${v.tenantName} (Room ${v.roomNumber || v.room || '—'})</p>
          <p class="text-[9px] text-slate-450 mt-1">Reason: ${v.purpose || '—'}</p>
        </div>
        <div class="text-right space-y-1">
          <span class="px-2 py-0.5 bg-teal-50 border border-teal-100 text-teal-600 text-[9px] font-bold rounded-full">${v.approvalStatus || 'Approved'}</span>
          <p class="text-[8px] text-slate-400 mt-1">${v.checkInTime ? v.checkInTime.substring(11, 16) : ''}</p>
        </div>
      </div>
    `).join('');
  } catch (error) {
    console.error('Error loading visitors list:', error);
  }
}

// 9. AUDIT LOGS LIST
async function loadAuditLogs() {
  const container = document.getElementById('logs-list-container');
  if (!container) return;
  
  try {
    const logs = await window.apiRequest('/audit-logs');
    container.innerHTML = logs.map(l => `
      <div class="py-2.5 flex items-start justify-between gap-3 text-[11px]">
        <div>
          <span class="font-bold text-slate-800 block">[${l.action}] ${l.details}</span>
          <span class="text-[9px] text-slate-400 mt-0.5">Admin: ${l.user || 'System'}</span>
        </div>
        <span class="text-[9px] text-slate-400 flex-shrink-0">${l.date ? l.date.substring(5, 16) : ''}</span>
      </div>
    `).join('');
  } catch (error) {
    console.error('Error loading audit logs list:', error);
  }
}

/* --- Form Submit Operations --- */

// 1. Add Tenant Submission
window.submitAddTenant = async function(e) {
  e.preventDefault();
  showLoader();
  
  const form = e.target;
  const formData = new FormData(form);
  const data = Object.fromEntries(formData.entries());
  
  // Set required default values not in simple mobile form
  data.joinedDate = new Date().toISOString().split('T')[0];
  data.checkInDate = data.joinedDate;
  data.status = 'Active';
  data.deposit = Number(data.deposit || 0);
  
  try {
    await window.apiRequest('/tenants', {
      method: 'POST',
      body: JSON.stringify(data)
    });
    if (window.UI) window.UI.toast('Tenant successfully registered! 🏠', 'success');
    closeModal('modal-add-tenant');
    form.reset();
    
    // Refresh stats and dropdown options
    await loadDashboardData();
    await prefillFormDropdowns();
  } catch (error) {
    console.error('Failed to create tenant:', error);
    if (window.UI) window.UI.toast(error.message || 'Failed to register tenant', 'error');
  }
  hideLoader();
};

// 2. Collect Rent Submission
window.submitCollectRent = async function(e) {
  e.preventDefault();
  showLoader();
  
  const form = e.target;
  const formData = new FormData(form);
  const data = Object.fromEntries(formData.entries());
  
  const txnId = "TXN-" + Math.floor(100000 + Math.random() * 900000);
  
  const payload = {
    tenantId: data.tenant_id,
    amount: Number(data.amount || 0),
    electricityAmount: Number(data.electricity_amount || 0),
    miscAmount: Number(data.misc_amount || 0),
    dueDate: new Date().toISOString().split('T')[0],
    paymentStatus: data.status.toLowerCase(),
    paymentMethod: 'UPI',
    transactionId: txnId,
    notes: 'Recorded via mobile portal'
  };
  
  try {
    await window.apiRequest('/rents', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (window.UI) window.UI.toast('Rent collection invoice registered! 🧾', 'success');
    closeModal('modal-collect-rent');
    form.reset();
    
    // Refresh dashboard and lists
    await loadDashboardData();
    if (activeTab === 'rent') await loadRentList();
  } catch (error) {
    console.error('Failed to log rent details:', error);
    if (window.UI) window.UI.toast(error.message || 'Rent collection failed', 'error');
  }
  hideLoader();
};

// 3. Add Complaint Submission
window.submitAddComplaint = async function(e) {
  e.preventDefault();
  showLoader();
  
  const form = e.target;
  const formData = new FormData(form);
  const data = Object.fromEntries(formData.entries());
  
  const payload = {
    tenantId: data.tenant_id,
    category: data.category,
    priority: data.priority,
    title: data.title,
    description: data.description,
    status: 'Pending'
  };
  
  try {
    await window.apiRequest('/complaints', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (window.UI) window.UI.toast('Complaint filed successfully! 📢', 'success');
    closeModal('modal-add-complaint');
    form.reset();
    
    // Refresh dashboard stats
    await loadDashboardData();
    if (activeTab === 'complaints') await loadComplaintsList();
  } catch (error) {
    console.error('Failed to log complaint:', error);
    if (window.UI) window.UI.toast(error.message || 'Failed to file complaint', 'error');
  }
  hideLoader();
};

// 4. Add Notice Announcement Submission
window.submitAddNotice = async function(e) {
  e.preventDefault();
  showLoader();
  
  const form = e.target;
  const formData = new FormData(form);
  const data = Object.fromEntries(formData.entries());
  
  const payload = {
    propertyId: activePropertyId === 'all' ? null : activePropertyId,
    title: data.title,
    content: data.content,
    category: 'General',
    targetAudience: data.target_audience,
    status: 'Active'
  };
  
  try {
    await window.apiRequest('/notices', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (window.UI) window.UI.toast('Announcement broadcasted successfully! 📢', 'success');
    closeModal('modal-add-notice');
    form.reset();
    
    // Refresh notices list if visible
    if (currentView === 'notices') await loadNoticesList();
  } catch (error) {
    console.error('Failed to publish notice announcement:', error);
    if (window.UI) window.UI.toast(error.message || 'Notice broadcast failed', 'error');
  }
  hideLoader();
};

// 5. Visitor entry log Checkin
window.submitVisitorEntry = async function(e) {
  e.preventDefault();
  showLoader();
  
  const form = e.target;
  const formData = new FormData(form);
  const data = Object.fromEntries(formData.entries());
  
  const payload = {
    tenantId: data.tenant_id,
    visitorName: data.name,
    phone: data.phone,
    purpose: data.purpose,
    relation: 'Friend',
    status: 'inside'
  };
  
  try {
    await window.apiRequest('/visitors', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (window.UI) window.UI.toast('Visitor check-in logged! 📝', 'success');
    closeModal('modal-visitor-entry');
    form.reset();
    
    // Refresh lists
    if (currentView === 'visitors') await loadVisitorsList();
  } catch (error) {
    console.error('Failed to log visitor:', error);
    if (window.UI) window.UI.toast(error.message || 'Visitor log checkin failed', 'error');
  }
  hideLoader();
};

/* --- Dynamic Room Occupancy Details & Resident Profiles Cache System --- */
let roomDetailsCache = {};

window.showRoomDetailsModal = async function(roomId, forceRefresh = false) {
  if (window.showLoader) window.showLoader();
  
  try {
    let room;
    if (!forceRefresh && roomDetailsCache[roomId]) {
      room = roomDetailsCache[roomId];
    } else {
      room = await window.apiRequest(`/rooms/${roomId}`);
      roomDetailsCache[roomId] = room;
    }
    
    // Fetch residents assigned to this room
    const tenants = await window.apiRequest('/tenants');
    const residents = tenants.filter(t => String(t.roomId) === String(roomId) && t.status !== 'Checked Out');
    
    // Setup title
    const titleEl = document.getElementById('room-details-title');
    if (titleEl) titleEl.innerText = `Unit ${room.roomNumber} Occupancy`;
    
    const availableBeds = room.totalBeds - residents.length;
    const isFull = availableBeds <= 0;
    const statusText = isFull ? 'Full' : (residents.length > 0 ? 'Partial' : 'Available');
    const badgeClass = isFull ? 'status-badge-unpaid' : (residents.length > 0 ? 'status-badge-pending' : 'status-badge-paid');
    
    const detailsContainer = document.getElementById('room-details-modal-body');
    if (detailsContainer) {
      let occupantsHtml = '';
      if (residents.length === 0) {
        occupantsHtml = `
          <div class="flex flex-col items-center justify-center p-6 bg-slate-50 border border-slate-150 rounded-2xl text-center my-3">
            <div class="w-12 h-12 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mb-2">
              <i data-lucide="users" class="w-5 h-5"></i>
            </div>
            <span class="font-extrabold text-slate-800 text-[11px] uppercase tracking-wide">No Residents Assigned</span>
            <p class="text-[9.5px] text-slate-400 mt-0.5 max-w-[220px]">No residents are currently assigned to this room.</p>
          </div>
        `;
      } else {
        occupantsHtml = `
          <div class="space-y-3">
            <h4 class="font-bold text-slate-800 text-[10px] uppercase tracking-wider">Assigned Residents</h4>
            <div class="space-y-2">
              ${residents.map(res => {
                const initials = res.name ? res.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() : '??';
                const rentStatusClass = res.rentStatus === 'Paid' ? 'status-badge-paid' : (res.rentStatus === 'Pending' ? 'status-badge-pending' : 'status-badge-unpaid');
                const rentLabel = res.rentStatus || 'Paid';
                
                return `
                  <div class="p-3 bg-slate-50 border border-slate-150 rounded-2xl space-y-2">
                    <div class="flex items-center justify-between">
                      <div class="flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 font-extrabold flex items-center justify-center text-[11px]">
                          ${initials}
                        </div>
                        <div>
                          <h5 class="font-bold text-slate-800 text-xs">${res.name}</h5>
                          <p class="text-[9.5px] text-slate-450">ID: ${res.id} • Bed ${res.bedNumber || '—'}</p>
                        </div>
                      </div>
                      <span class="px-2 py-0.5 rounded-full text-[8.5px] font-bold border ${rentStatusClass}">${rentLabel}</span>
                    </div>
                    <div class="grid grid-cols-2 gap-2 text-[9.5px] pt-1.5 border-t border-slate-100">
                      <div>
                        <span class="text-slate-400 block">Phone</span>
                        <span class="text-slate-700 font-medium">${res.phone || '—'}</span>
                      </div>
                      <div>
                        <span class="text-slate-400 block">Email</span>
                        <span class="text-slate-750 font-medium truncate block max-w-[120px]">${res.email || '—'}</span>
                      </div>
                      <div>
                        <span class="text-slate-400 block">Check-in Date</span>
                        <span class="text-slate-700 font-medium">${res.checkInDate ? new Date(res.checkInDate).toLocaleDateString() : '—'}</span>
                      </div>
                      <div>
                        <span class="text-slate-400 block">Emergency Relation</span>
                        <span class="text-slate-700 font-medium">${res.emergencyContact?.name || '—'} (${res.emergencyContact?.relation || 'Parent'})</span>
                      </div>
                    </div>
                    <div class="flex gap-2 pt-1">
                      <button class="flex-1 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl font-bold text-[10px] cursor-pointer" onclick="showResidentProfileModal('${res.id}')">
                        View Profile
                      </button>
                      <button class="flex-1 py-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-100 rounded-xl font-bold text-[10px] cursor-pointer" onclick="vacateResidentFromModal('${res.id}', '${roomId}')">
                        Vacate Resident
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `;
      }
      
      const assignBtnHtml = !isFull 
        ? `<button class="flex-1 py-2.5 bg-[#7DC242] text-white hover:bg-[#5fa832] rounded-xl font-bold text-[11px] shadow-sm cursor-pointer" onclick="assignResidentFromRoom('${room.propertyId}', '${room.id}')">
             Assign Resident
           </button>`
        : ``;
        
      detailsContainer.innerHTML = `
        <div class="space-y-3.5">
          <div class="grid grid-cols-2 gap-2 bg-slate-50 border border-slate-150 p-3.5 rounded-2xl text-[10px]">
            <div>
              <span class="text-slate-400 block">Floor</span>
              <span class="text-slate-800 font-bold text-xs">Floor ${room.floor}</span>
            </div>
            <div>
              <span class="text-slate-400 block">Room Type</span>
              <span class="text-slate-800 font-bold text-xs">${room.type}</span>
            </div>
            <div>
              <span class="text-slate-400 block">Beds Allocation</span>
              <span class="text-slate-800 font-bold text-xs">${residents.length} / ${room.totalBeds} Beds occupied</span>
            </div>
            <div>
              <span class="text-slate-400 block">Monthly Rent</span>
              <span class="text-slate-800 font-bold text-xs">₹${room.price.toLocaleString()}/mo</span>
            </div>
            <div class="col-span-2 pt-2 border-t border-slate-100 flex items-center justify-between">
              <span class="text-slate-400 block">Allocation Status</span>
              <span class="px-2 py-0.5 border text-[9px] font-bold rounded-full ${badgeClass}">${statusText}</span>
            </div>
          </div>
          
          ${!isFull ? `<div class="bg-emerald-50 border border-emerald-100 text-emerald-700 px-3 py-2 rounded-xl text-[10px] font-bold">Available Bed(s): ${availableBeds}</div>` : ''}
  
          ${occupantsHtml}
          
          <div class="flex gap-2 pt-2 border-t border-slate-50">
            <button class="flex-1 py-2.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl font-bold text-[11px] cursor-pointer" onclick="openRoomEditModal('${room.id}', '${room.roomNumber}', '${room.floor}', '${room.type}', '${room.totalBeds}', '${room.price}')">
              Edit Room
            </button>
            ${assignBtnHtml}
          </div>
        </div>
      `;
    }
    
    if (window.hideLoader) window.hideLoader();
    window.openModal('modal-room-details');
    if (window.lucide) window.lucide.createIcons();
  } catch (error) {
    console.error('Error fetching room occupancy data:', error);
    if (window.hideLoader) window.hideLoader();
    
    // Display error toast notification and prevent modal open
    if (window.UI && window.UI.toast) {
      window.UI.toast(`Failed to load room details: ${error.message || 'Network error'}`, 'error');
    } else {
      alert(`Failed to load room details: ${error.message || 'Network error'}`);
    }
  }
};

window.showResidentProfileModal = async function(tenantId) {
  window.openModal('modal-tenant-profile');
  const detailsContainer = document.getElementById('tenant-profile-modal-body');
  if (!detailsContainer) return;
  
  detailsContainer.innerHTML = `
    <div class="animate-pulse space-y-4">
      <div class="h-10 bg-slate-200 rounded-xl"></div>
      <div class="h-12 bg-slate-100 rounded-2xl"></div>
    </div>
  `;
  
  try {
    const res = await window.apiRequest(`/tenants/${tenantId}`);
    const initials = res.name ? res.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() : '??';
    const docDownloadLink = res.docUrl ? `<a href="${res.docUrl}" target="_blank" class="text-blue-600 underline font-bold mt-1 block">View Aadhaar / ID PDF</a>` : '<span class="text-slate-400 block mt-1">No ID document uploaded</span>';
    
    detailsContainer.innerHTML = `
      <div class="space-y-3.5">
        <div class="flex items-center gap-3 bg-slate-50 border border-slate-150 p-3 rounded-2xl">
          <div class="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 font-extrabold flex items-center justify-center text-sm">
            ${initials}
          </div>
          <div>
            <h4 class="font-extrabold text-slate-800 text-sm">${res.name}</h4>
            <span class="text-[9.5px] text-slate-400 block">Common ID: ${res.commonId || 'N/A'}</span>
          </div>
        </div>
        
        <div class="bg-slate-50 border border-slate-150 p-3 rounded-2xl space-y-2 text-[10px]">
          <div>
            <span class="text-slate-400 block">Phone Number</span>
            <span class="text-slate-800 font-bold">${res.phone || '—'}</span>
          </div>
          <div>
            <span class="text-slate-400 block">Email Address</span>
            <span class="text-slate-850 font-bold block truncate">${res.email || '—'}</span>
          </div>
          <div>
            <span class="text-slate-400 block">ID Verification</span>
            <span class="text-slate-800 font-bold block">${res.idProofType || 'Aadhaar Card'}: ${res.idProofNumber || '—'}</span>
            ${docDownloadLink}
          </div>
          <div>
            <span class="text-slate-400 block">Emergency Contact</span>
            <span class="text-slate-800 font-bold block">${res.emergencyContact?.name || '—'} (${res.emergencyContact?.relation || 'Parent'}) - ${res.emergencyContact?.phone || '—'}</span>
          </div>
        </div>
      </div>
    `;
    if (window.lucide) window.lucide.createIcons();
  } catch (error) {
    console.error('Failed to load resident profile:', error);
    detailsContainer.innerHTML = `<span class="text-rose-500 text-[10px]">Failed to load profile. Please try again.</span>`;
  }
};

window.assignResidentFromRoom = async function(propertyId, roomId) {
  window.closeModal('modal-room-details');
  window.openModal('modal-add-tenant');
  
  const propSelect = document.getElementById('tenant-form-property');
  if (propSelect) {
    propSelect.value = propertyId;
  }
  
  await window.populateFormRooms(propertyId, 'tenant-form-room');
  const roomSelect = document.getElementById('tenant-form-room');
  if (roomSelect) {
    roomSelect.value = roomId;
  }
};

window.vacateResidentFromModal = async function(tenantId, roomId) {
  if (!confirm('Are you sure you want to checkout/vacate this resident?')) return;
  
  showLoader();
  try {
    await window.apiRequest(`/tenants/checkout/${tenantId}`, 'POST');
    if (window.UI) window.UI.toast('Resident checked out successfully! 🚪', 'success');
    
    delete roomDetailsCache[roomId];
    await showRoomDetailsModal(roomId, true);
    await loadRoomsList();
  } catch (error) {
    console.error('Failed to checkout resident:', error);
    if (window.UI) window.UI.toast('Vacate failed', 'error');
  }
  hideLoader();
};

window.openRoomEditModal = function(id, roomNumber, floor, type, totalBeds, price) {
  window.openModal('modal-edit-room');
  document.getElementById('edit-room-id').value = id;
  document.getElementById('edit-room-number').value = roomNumber;
  document.getElementById('edit-room-floor').value = floor;
  document.getElementById('edit-room-type').value = type;
  document.getElementById('edit-room-total-beds').value = totalBeds;
  document.getElementById('edit-room-price').value = price;
};

window.submitEditRoom = async function(e) {
  e.preventDefault();
  const form = e.target;
  const id = document.getElementById('edit-room-id').value;
  const payload = {
    roomNumber: form.roomNumber.value,
    floor: Number(form.floor.value),
    roomType: form.type.value,
    totalBeds: Number(form.totalBeds.value),
    price: Number(form.price.value)
  };
  
  showLoader();
  try {
    await window.apiRequest(`/rooms/${id}`, 'PUT', payload);
    if (window.UI) window.UI.toast('Room details updated! 💾', 'success');
    window.closeModal('modal-edit-room');
    
    delete roomDetailsCache[id];
    await showRoomDetailsModal(id, true);
    await loadRoomsList();
  } catch (error) {
    console.error('Failed to edit room details:', error);
    if (window.UI) window.UI.toast('Room update failed', 'error');
  }
  hideLoader();
};
