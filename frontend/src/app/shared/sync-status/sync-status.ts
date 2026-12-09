import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { OfflineSyncService } from '../../core/services/offline-sync';
import { TranslatePipe } from '../../core/services/language';

@Component({
  selector: 'app-sync-status',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  templateUrl: './sync-status.html',
  styleUrl: './sync-status.scss'
})
export class SyncStatus {
  showQueue = false;
  actionError = '';

  constructor(public sync: OfflineSyncService) {}

  async syncNow(): Promise<void> {
    this.actionError = '';
    try {
      await this.sync.syncNow();
    } catch (error) {
      this.actionError = error instanceof Error ? error.message : 'Could not sync saved sales';
    }
  }

  async retry(id: string): Promise<void> {
    this.actionError = '';
    try {
      await this.sync.retryOperation(id);
    } catch (error) {
      this.actionError = error instanceof Error ? error.message : 'Could not retry this sale';
    }
  }
}
