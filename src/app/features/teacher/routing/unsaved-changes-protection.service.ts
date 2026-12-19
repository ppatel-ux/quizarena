import { closeDialogOnDestroy } from '../../../shared/dialogs/page-dialog';
import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../../core/auth/auth.service';
import { ConfirmationDialog } from '../../../shared/dialogs/confirmation-dialog';
import type { ConfirmationDialogData } from '../../../shared/dialogs/confirmation-dialog.model';

@Service()
export class UnsavedChangesProtectionService {
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private shouldWarn: () => boolean = () => false;
  private dialogData: ConfirmationDialogData | null = null;
  private pendingDecision: Promise<boolean> | null = null;
  private bypassProtection = false;
  private beforeUnloadRegistered = false;

  private readonly beforeUnloadHandler = (event: BeforeUnloadEvent): void => {
    if (!this.shouldProtect()) {
      return;
    }
    event.preventDefault();
    event.returnValue = '';
  };

  constructor() {
    this.destroyRef.onDestroy(() => this.updateBeforeUnloadListener(false));
  }

  configure(shouldWarn: () => boolean, dialogData: ConfirmationDialogData): void {
    this.shouldWarn = shouldWarn;
    this.dialogData = dialogData;
  }

  canDeactivate(): boolean | Promise<boolean> {
    if (!this.shouldProtect() || !this.dialogData) {
      return true;
    }
    if (this.pendingDecision) {
      return this.pendingDecision;
    }

    const dialogRef = closeDialogOnDestroy(this.dialog.open<ConfirmationDialog, ConfirmationDialogData, boolean>(
      ConfirmationDialog,
      {
        data: this.dialogData,
        ariaLabelledBy: 'confirmation-dialog-title',
        autoFocus: 'dialog',
        maxWidth: 'min(480px, calc(100vw - 32px))',
      },
    ), this.destroyRef);

    this.pendingDecision = firstValueFrom(dialogRef.afterClosed())
      .then((leave) => {
        this.pendingDecision = null;
        if (leave) {
          this.allowLeaving();
          return true;
        }
        return false;
      })
      .catch(() => {
        this.pendingDecision = null;
        return false;
      });

    return this.pendingDecision;
  }

  syncBeforeUnload(): void {
    this.updateBeforeUnloadListener(this.shouldProtect());
  }

  allowLeaving(): void {
    this.bypassProtection = true;
    this.updateBeforeUnloadListener(false);
  }

  reset(): void {
    this.bypassProtection = false;
    this.syncBeforeUnload();
  }

  private shouldProtect(): boolean {
    return this.auth.currentUser() !== null && !this.bypassProtection && this.shouldWarn();
  }

  private updateBeforeUnloadListener(shouldRegister: boolean): void {
    const windowRef = this.document.defaultView;
    if (!windowRef) {
      return;
    }
    if (shouldRegister && !this.beforeUnloadRegistered) {
      windowRef.addEventListener('beforeunload', this.beforeUnloadHandler);
      this.beforeUnloadRegistered = true;
    } else if (!shouldRegister && this.beforeUnloadRegistered) {
      windowRef.removeEventListener('beforeunload', this.beforeUnloadHandler);
      this.beforeUnloadRegistered = false;
    }
  }
}
