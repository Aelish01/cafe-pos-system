import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth';
import { SyncStatus } from '../../shared/sync-status/sync-status';
import { TranslatePipe } from '../../core/services/language';

@Component({
  selector: 'app-amul-layout',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive, RouterOutlet, SyncStatus, TranslatePipe],
  templateUrl: './amul-layout.html'
})
export class AmulLayout {
  constructor(public authService: AuthService) {}
}
