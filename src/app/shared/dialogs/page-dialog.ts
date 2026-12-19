import { DestroyRef } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';

// A dialog belongs to the page that opened it.
export function closeDialogOnDestroy<T, R>(
  dialog: MatDialogRef<T, R>,
  destroyRef: DestroyRef,
): MatDialogRef<T, R> {
  const unregister = destroyRef.onDestroy(() => dialog.close());
  dialog.afterClosed().subscribe(() => unregister());
  return dialog;
}
