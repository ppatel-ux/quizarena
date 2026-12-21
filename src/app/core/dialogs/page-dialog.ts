import { DestroyRef } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

// A dialog belongs to the page that opened it.
export function closeDialogOnDestroy<T, R>(
  dialog: MatDialogRef<T, R>,
  destroyRef: DestroyRef,
): MatDialogRef<T, R> {
  const unregister = destroyRef.onDestroy(() => dialog.close());
  void firstValueFrom(dialog.afterClosed(), { defaultValue: undefined }).then(unregister, unregister);
  return dialog;
}
