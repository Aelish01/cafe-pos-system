import { ChangeDetectorRef, Component } from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { CommonModule } from '@angular/common';
import { AuthService } from '../../../core/services/auth';
import { HttpErrorResponse } from '@angular/common/http';
import { TranslatePipe } from '../../../core/services/language';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    TranslatePipe
  ],
  templateUrl: './login.html',
  styleUrl: './login.scss'
})
export class Login {
  form: FormGroup;
  loading = false;

  constructor(
    private fb: FormBuilder,
    private authService: AuthService,
    private router: Router,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef
  ) {
    this.form = this.fb.group({
      username: ['', Validators.required],
      password: ['', Validators.required]
    });
  }

  submit() {
    if (this.form.invalid) return;
    this.loading = true;
    const username = this.form.value.username.trim();
    const password = this.form.value.password;
    if (navigator.onLine === false) {
      void this.signInOffline(username, password);
      return;
    }
    this.authService.login(username, password).subscribe({
      next: (res) => {
        this.loading = false;
        if (res.terminalStatus === 'pending') {
          this.snackBar.open('This terminal is registered and waiting for admin approval. Sign in online again after approval to enable offline access.', 'Close', { duration: 7000 });
        } else if (res.terminalStatus === 'revoked') {
          this.snackBar.open('Offline access for this terminal was revoked. Ask an admin to approve it again.', 'Close', { duration: 6000 });
        } else if (res.terminalStatus === 'approved') {
          void this.authService.cacheOfflineAccess(username, password, res).catch(error => {
            this.snackBar.open(error.message || 'Could not save offline sign-in on this terminal.', 'Close', { duration: 5000 });
          });
        }
        this.cdr.markForCheck();
        this.navigateForUser(res.user);
      },
      error: (err) => {
        if (err instanceof HttpErrorResponse && (err.status === 0 || navigator.onLine === false)) {
          void this.signInOffline(username, password);
          return;
        }
        this.loading = false;
        this.snackBar.open(err.error?.message || 'Login failed', 'Close', { duration: 3000 });
        this.cdr.markForCheck();
      }
    });
  }

  private async signInOffline(username: string, password: string): Promise<void> {
    try {
      const user = await this.authService.loginOffline(username, password);
      this.snackBar.open('Offline sign-in successful. Bills will sync when connection returns.', 'Close', { duration: 5000 });
      this.navigateForUser(user);
    } catch (error) {
      this.loading = false;
      this.snackBar.open(error instanceof Error ? error.message : 'Offline sign-in failed', 'Close', { duration: 5000 });
      this.cdr.markForCheck();
    }
  }

  private navigateForUser(user: { role: string; businessUnit: string }): void {
    this.loading = false;
    this.cdr.markForCheck();
    if (user.role === 'admin') {
      void this.router.navigate(['/admin/dashboard']);
    } else if (user.role === 'amulAdmin') {
      void this.router.navigate(['/amul/manager']);
    } else if (user.businessUnit === 'amul') {
      void this.router.navigate(['/amul/billing']);
    } else {
      void this.router.navigate(['/pos/billing']);
    }
  }
}
