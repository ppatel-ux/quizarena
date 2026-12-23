import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

export function isNonBlank(control: AbstractControl): ValidationErrors | null { 
  // abstract control is used here to allow this validator to be applied to any form control type (FormControl, FormGroup, FormArray)
  // alternative is to use Validators.required, but this custom validator trims whitespace and checks for non-empty strings
  return typeof control.value === 'string' && control.value.trim().length > 0
    ? null
    : { required: true };
}

// Returns a validator function that checks if the trimmed length of the control's value is within the specified min and max range.
// alternative is to use Validators.minLength and Validators.maxLength, but this custom validator trims whitespace before checking length
export function trimmedLength(min: number, max: number): ValidatorFn {
  return (control) => {
    if (typeof control.value !== 'string') return null;

    const actualLength = control.value.trim().length;
    if (actualLength < min) {
      return { minlength: { requiredLength: min, actualLength } };
    }
    return actualLength > max ? { maxlength: { requiredLength: max, actualLength } } : null;
  };
}
