import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';

import { TranslationService } from '../../../../core/services/translation.service';

const SLOW_LOADING_NOTICE_DELAY_MS = 4_000;

@Component({
  selector: 'app-loading-state',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './loading-state.component.html',
  styleUrl: './loading-state.component.scss',
})
export class LoadingStateComponent implements OnInit, OnDestroy {
  showSlowNotice = false;
  private slowNoticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(public readonly translationService: TranslationService) {}

  ngOnInit(): void {
    this.slowNoticeTimer = setTimeout(() => {
      this.showSlowNotice = true;
    }, SLOW_LOADING_NOTICE_DELAY_MS);
  }

  ngOnDestroy(): void {
    if (this.slowNoticeTimer !== null) {
      clearTimeout(this.slowNoticeTimer);
    }
  }
}
