import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TranslatePipe } from '../../core/services/language';

export interface PageChange {
  page: number;
  pageSize: number;
}

@Component({
  selector: 'app-pagination-controls',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  templateUrl: './pagination-controls.html',
  styleUrl: './pagination-controls.scss'
})
export class PaginationControls {
  @Input() totalItems = 0;
  @Input() page = 1;
  @Input() pageSize = 10;
  @Output() pageChange = new EventEmitter<PageChange>();

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.totalItems / this.pageSize));
  }

  get startItem(): number {
    return this.totalItems ? (this.page - 1) * this.pageSize + 1 : 0;
  }

  get endItem(): number {
    return Math.min(this.page * this.pageSize, this.totalItems);
  }

  changePageSize(value: string): void {
    this.pageChange.emit({ page: 1, pageSize: Number(value) });
  }

  moveTo(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.page) return;
    this.pageChange.emit({ page, pageSize: this.pageSize });
  }
}
