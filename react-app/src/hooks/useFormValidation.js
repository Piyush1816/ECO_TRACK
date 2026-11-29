import { useState, useCallback } from 'react';

/**
 * Reusable form state and field validation hook.
 */
export function useFormValidation(initialValues, validateFn) {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});

  const handleChange = useCallback((field, value) => {
    setValues((prev) => {
      const next = { ...prev, [field]: value };
      if (touched[field] && validateFn) {
        const validationErrors = validateFn(next);
        setErrors(validationErrors);
      }
      return next;
    });
  }, [touched, validateFn]);

  const handleBlur = useCallback((field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    if (validateFn) {
      const validationErrors = validateFn(values);
      setErrors(validationErrors);
    }
  }, [values, validateFn]);

  const validateAll = useCallback(() => {
    if (!validateFn) return true;
    const allTouched = Object.keys(values).reduce((acc, key) => {
      acc[key] = true;
      return acc;
    }, {});
    setTouched(allTouched);
    const validationErrors = validateFn(values);
    setErrors(validationErrors);
    return Object.keys(validationErrors).length === 0;
  }, [values, validateFn]);

  const resetForm = useCallback(() => {
    setValues(initialValues);
    setErrors({});
    setTouched({});
  }, [initialValues]);

  return {
    values,
    errors,
    touched,
    handleChange,
    handleBlur,
    validateAll,
    resetForm,
    setValues,
  };
}
