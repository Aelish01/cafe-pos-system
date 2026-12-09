import { Component, inject } from '@angular/core';
import { LanguageService } from '../../core/services/language';

@Component({
  selector: 'app-language-switcher',
  standalone: true,
  template: `
    <button class="language-switcher" type="button" (click)="toggleLanguage()"
      [attr.aria-label]="languageService.language() === 'en' ? 'Switch to Gujarati' : 'Switch to English'">
      {{ languageService.language() === 'en' ? 'EN | ગુજરાતી' : 'ગુજરાતી | EN' }}
    </button>
  `
})
export class LanguageSwitcher {
  readonly languageService = inject(LanguageService);

  toggleLanguage(): void {
    this.languageService.setLanguage(this.languageService.language() === 'en' ? 'gu' : 'en');
  }
}
