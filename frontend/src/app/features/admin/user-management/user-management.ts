import { ChangeDetectorRef, Component, OnInit, OnDestroy, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { MatSidenav, MatSidenavModule } from '@angular/material/sidenav';
import { MatTableModule } from '@angular/material/table';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog, MatDialogModule, MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatCardModule } from '@angular/material/card';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatListModule } from '@angular/material/list';
import { MatDividerModule } from '@angular/material/divider';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterModule } from '@angular/router';
import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { Subscription } from 'rxjs';
import { UserService, User, OfflineDevice } from '../../../core/services/user';
import { AuthService } from '../../../core/services/auth';
import { PageChange, PaginationControls } from '../../../shared/pagination-controls/pagination-controls';
import { TranslatePipe } from '../../../core/services/language';

@Component({
  selector: 'app-user-dialog',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MatFormFieldModule, MatInputModule,
            MatSelectModule, MatButtonModule, MatDialogModule, TranslatePipe],
  template: `
    <h2 mat-dialog-title>{{ (data ? 'Edit' : 'Add') | translate }} {{ 'User' | translate }}</h2>
    <mat-dialog-content>
      <form [formGroup]="form">
        <mat-form-field appearance="outline" style="width:100%;margin-bottom:.75rem">
          <mat-label>{{ 'Username' | translate }}</mat-label>
          <input matInput formControlName="username" required>
        </mat-form-field>
        <mat-form-field appearance="outline" style="width:100%;margin-bottom:.75rem">
          <mat-label>{{ 'Full Name' | translate }}</mat-label>
          <input matInput formControlName="name" required>
        </mat-form-field>
        <mat-form-field appearance="outline" style="width:100%;margin-bottom:.75rem" *ngIf="!data">
          <mat-label>{{ 'Password' | translate }}</mat-label>
          <input matInput type="password" formControlName="password">
          <mat-hint>At least 6 characters</mat-hint>
        </mat-form-field>
        <mat-form-field appearance="outline" style="width:100%;margin-bottom:.75rem">
          <mat-label>Role</mat-label>
          <mat-select formControlName="role" required (selectionChange)="onRoleChange($event.value)">
            <mat-option value="seller">Seller</mat-option>
            <mat-option value="amulAdmin">Amul Manager</mat-option>
            <mat-option value="admin">Admin</mat-option>
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline" style="width:100%;margin-bottom:.75rem"
          *ngIf="form.get('role')?.value === 'seller'">
          <mat-label>POS Access</mat-label>
          <mat-select formControlName="businessUnit" required>
            <mat-option value="cafe">Cafe POS only</mat-option>
            <mat-option value="amul">Happiness Garden POS only</mat-option>
          </mat-select>
          <mat-hint>This seller can access only the selected business.</mat-hint>
        </mat-form-field>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Cancel</button>
      <button mat-raised-button color="primary" (click)="save()" [disabled]="form.invalid">Save</button>
    </mat-dialog-actions>
  `
})
export class UserDialog {
  data = inject(MAT_DIALOG_DATA);
  dialogRef = inject(MatDialogRef);
  fb = inject(FormBuilder);
  userService = inject(UserService);
  snackBar = inject(MatSnackBar);
  authService = inject(AuthService);
  form: FormGroup;

  constructor() {
    this.form = this.fb.group({
      username: [this.data?.username || '', Validators.required],
      name:     [this.data?.name || '',     Validators.required],
      password: ['', this.data ? [] : [Validators.required, Validators.minLength(6)]],
      role:     [this.data?.role || 'seller', Validators.required],
      businessUnit: [this.data?.businessUnit || 'cafe', Validators.required]
    });
  }

  onRoleChange(role: 'admin' | 'seller' | 'amulAdmin'): void {
    this.form.controls['businessUnit'].setValue(
      role === 'admin' ? 'both' : role === 'amulAdmin' ? 'amul' : 'cafe'
    );
  }

  save() {
    if (this.form.invalid) return;
    const businessUnit = this.form.value.role === 'admin'
      ? 'both'
      : this.form.value.role === 'amulAdmin' ? 'amul' : this.form.value.businessUnit;
    const payload = this.data
      ? { username: this.form.value.username.trim(), name: this.form.value.name, role: this.form.value.role, businessUnit }
      : { ...this.form.value, businessUnit };
    const op = this.data?._id
      ? this.userService.update(this.data._id, payload)
      : this.userService.create(payload);
    op.subscribe({
      next: user => {
        if (user._id === this.authService.getUser()?.id) {
          this.authService.updateCurrentUser({
            username: user.username,
            name: user.name,
            role: user.role,
            businessUnit: user.businessUnit
          });
        }
        this.snackBar.open('User saved!', 'Close', { duration: 2500 });
        this.dialogRef.close(true);
      },
      error: (e) => this.snackBar.open(e.error?.message || 'Failed to save user', 'Close', { duration: 3000 })
    });
  }
}

@Component({
  selector: 'app-reset-password-dialog',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>Change Password</h2>
    <mat-dialog-content>
      <p *ngIf="data.username">Set a new password for @{{ data.username }}.</p>
      <form [formGroup]="form">
        <mat-form-field appearance="outline" style="width:100%">
          <mat-label>New Password</mat-label>
          <input matInput type="password" formControlName="password" required>
          <mat-hint>At least 6 characters</mat-hint>
        </mat-form-field>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Cancel</button>
      <button mat-raised-button color="primary" (click)="save()" [disabled]="form.invalid">Save password</button>
    </mat-dialog-actions>
  `
})
export class ResetPasswordDialog {
  data = inject(MAT_DIALOG_DATA);
  dialogRef = inject(MatDialogRef);
  fb = inject(FormBuilder);
  userService = inject(UserService);
  snackBar = inject(MatSnackBar);
  form: FormGroup;

  constructor() {
    this.form = this.fb.group({ password: ['', [Validators.required, Validators.minLength(6)]] });
  }

  save() {
    if (this.form.invalid) return;
    this.userService.resetPassword(this.data.id, this.form.value.password).subscribe({
      next: () => { this.snackBar.open('Password reset!', 'Close', { duration: 2500 }); this.dialogRef.close(true); },
      error: (e) => this.snackBar.open(e.error?.message || 'Failed', 'Close', { duration: 3000 })
    });
  }
}

@Component({
  selector: 'app-user-management',
  standalone: true,
  imports: [
    CommonModule,
    MatTableModule, MatButtonModule, MatIconModule, MatCardModule,
    MatSnackBarModule, MatSidenavModule, MatToolbarModule,
    MatListModule, MatDividerModule, MatProgressSpinnerModule, MatTooltipModule,
    RouterModule, MatDialogModule, PaginationControls, TranslatePipe
  ],
  templateUrl: './user-management.html',
  styleUrl: './user-management.scss'
})
export class UserManagement implements OnInit, OnDestroy {
  @ViewChild('sidenav') sidenav!: MatSidenav;

  users: User[] = [];
  offlineDevices: OfflineDevice[] = [];
  loadingDevices = true;
  displayedColumns = ['username', 'name', 'role', 'businessUnit', 'isActive', 'actions'];
  loading = true;
  isMobile = false;
  private bpSub!: Subscription;
  page = 1;
  pageSize = 10;
  totalItems = 0;

  constructor(
    private userService: UserService,
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    public authService: AuthService,
    private bp: BreakpointObserver,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit() {
    this.bpSub = this.bp.observe([Breakpoints.Handset, Breakpoints.TabletPortrait])
      .subscribe(r => {
        this.isMobile = r.matches;
        this.cdr.markForCheck();
      });
    this.loadUsers();
    this.loadOfflineDevices();
  }

  ngOnDestroy() { this.bpSub?.unsubscribe(); }

  loadUsers() {
    this.loading = true;
    this.userService.getAllPage({ page: this.page, limit: this.pageSize }).subscribe({
      next: (result) => {
        this.users = result.items;
        this.totalItems = result.total;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: () => {
        this.loading = false;
        this.cdr.markForCheck();
      }
    });
  }

  loadOfflineDevices(): void {
    this.loadingDevices = true;
    this.userService.getOfflineDevices().subscribe({
      next: devices => {
        this.offlineDevices = devices;
        this.loadingDevices = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.loadingDevices = false;
        this.snackBar.open(error.error?.message || 'Could not load registered terminals.', 'Close', { duration: 4000 });
        this.cdr.markForCheck();
      }
    });
  }

  updateDeviceStatus(device: OfflineDevice, status: 'approved' | 'revoked'): void {
    this.userService.updateOfflineDevice(device._id, status).subscribe({
      next: () => {
        this.snackBar.open(status === 'approved' ? 'Terminal approved for offline POS.' : 'Terminal access revoked.', 'Close', { duration: 3000 });
        this.loadOfflineDevices();
      },
      error: error => this.snackBar.open(error.error?.message || 'Could not update terminal approval.', 'Close', { duration: 4000 })
    });
  }

  onPageChange(event: PageChange): void {
    this.page = event.page;
    this.pageSize = event.pageSize;
    this.loadUsers();
  }

  openDialog(user?: User) {
    const ref = this.dialog.open(UserDialog, { width: '420px', maxWidth: '95vw', data: user });
    ref.afterClosed().subscribe(r => { if (r) this.loadUsers(); });
  }

  openResetPasswordDialog(user: User) {
    const ref = this.dialog.open(ResetPasswordDialog, {
      width: '380px',
      maxWidth: '95vw',
      data: { id: user._id, username: user.username }
    });
    ref.afterClosed().subscribe(r => { if (r) this.loadUsers(); });
  }

  accessLabel(user: User): string {
    if (user.role === 'admin' || user.businessUnit === 'both') return 'Cafe + Amul';
    if (user.role === 'amulAdmin') return 'Amul Manager';
    return user.businessUnit === 'amul' ? 'Amul POS' : 'Cafe POS';
  }

  toggleStatus(id: string) {
    this.userService.toggleStatus(id).subscribe({
      next: () => { this.snackBar.open('Status updated', 'Close', { duration: 2500 }); this.loadUsers(); },
      error: (e) => this.snackBar.open(e.error?.message || 'Failed', 'Close', { duration: 3000 })
    });
  }

  canDeleteUser(user: User): boolean {
    return !!user._id && user._id !== this.authService.getUser()?.id;
  }

  deleteUser(user: User): void {
    if (!this.canDeleteUser(user) || !user._id) return;
    const confirmed = window.confirm(
      `Delete ${user.name} (@${user.username})? This removes their login account. Existing bills and stock records will be retained.`
    );
    if (!confirmed) return;

    this.userService.delete(user._id).subscribe({
      next: response => {
        this.snackBar.open(response.message, 'Close', { duration: 3000 });
        this.loadUsers();
      },
      error: error => this.snackBar.open(
        error.error?.message || 'Could not delete user.',
        'Close',
        { duration: 4500 }
      )
    });
  }

  toggleSidenav() { this.sidenav.toggle(); }
  closeSidenavIfMobile() { if (this.isMobile) this.sidenav.close(); }
}
