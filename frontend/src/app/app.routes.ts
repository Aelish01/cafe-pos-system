import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth-guard';
import { adminGuard } from './core/guards/admin-guard';
import { businessUnitGuard } from './core/guards/business-unit-guard';
import { Login } from './features/auth/login/login';
import { Dashboard } from './features/admin/dashboard/dashboard';
import { MenuManagement } from './features/admin/menu-management/menu-management';
import { SalesReport } from './features/admin/sales-report/sales-report';
import { UserManagement } from './features/admin/user-management/user-management';
import { BillingScreen } from './features/pos/billing-screen/billing-screen';
import { CartScreen } from './features/pos/cart-screen/cart-screen';
import { BillsList } from './features/pos/bills-list/bills-list';
import { AmulLayout } from './features/amul/amul-layout';
import { AmulBilling } from './features/amul/amul-billing';
import { AmulProducts } from './features/amul/amul-products';
import { AmulInventory } from './features/amul/amul-inventory';
import { AmulDashboard } from './features/amul/amul-dashboard';
import { BarcodeTest } from './features/amul/barcode-test';
import { AmulTodaySales } from './features/amul/amul-today-sales';
import { AmulManager } from './features/amul/amul-manager';
import { amulManagerGuard } from './core/guards/amul-manager-guard';
import { AmulStorefront } from './features/amul/amul-storefront';
import { AmulAiManagement } from './features/amul/amul-ai-management';

export const routes: Routes = [
  { path: '', redirectTo: '/login', pathMatch: 'full' },
  { path: 'login', component: Login },
  { path: 'amul-store', component: AmulStorefront },
  { 
    path: 'admin', 
    canActivate: [authGuard, adminGuard], 
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      { path: 'dashboard', component: Dashboard },
      { path: 'menu', component: MenuManagement },
      { path: 'sales', component: SalesReport },
      { path: 'users', component: UserManagement },
    ]
  },
  { 
    path: 'pos', 
    canActivate: [authGuard, businessUnitGuard('cafe')],
    children: [
      { path: '', redirectTo: 'billing', pathMatch: 'full' },
      { path: 'billing', component: BillingScreen },
      { path: 'cart', component: CartScreen },
      { path: 'bills', component: BillsList },
    ]
  },
  {
    path: 'amul',
    component: AmulLayout,
    canActivate: [authGuard, businessUnitGuard('amul')],
    children: [
      { path: '', redirectTo: 'manager', pathMatch: 'full' },
      { path: 'billing', component: AmulBilling },
      { path: 'today-sales', component: AmulTodaySales },
      { path: 'manager', component: AmulManager, canActivate: [amulManagerGuard] },
      { path: 'scanner-test', component: BarcodeTest },
      { path: 'products', component: AmulProducts },
      { path: 'inventory', component: AmulInventory, canActivate: [amulManagerGuard] },
      { path: 'reports', component: AmulDashboard, canActivate: [amulManagerGuard] },
      { path: 'ai', component: AmulAiManagement, canActivate: [amulManagerGuard] },
    ]
  },
  { path: '**', redirectTo: '/login' },
];
