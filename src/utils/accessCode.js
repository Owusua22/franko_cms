import axios from 'axios';

const LAMBDA_BASE_URL = import.meta.env.VITE_LAMBDA_BASE_URL;
const ACCESS_CODE_KEY = 'admin_access_code';

export const getStoredAccessCode = () => {
  return localStorage.getItem(ACCESS_CODE_KEY);
};

export const clearAccessCode = () => {
  localStorage.removeItem(ACCESS_CODE_KEY);
};

export const storeAccessCode = (accessCode) => {
  localStorage.setItem(ACCESS_CODE_KEY, accessCode);
};

export const checkAccessCodeValidity = async () => {
  const storedCode = getStoredAccessCode();

  if (!storedCode) {
    return false;
  }

  try {
    const response = await axios.post(
      `${LAMBDA_BASE_URL}/?endpoint=/Auth/Verify-Access-Code`,
      { accessCode: storedCode },
      {
        headers: {
          'Content-Type': 'application/json',
        },
        timeout: 30000,
      }
    );

    return response.data?.success || false;
  } catch {
    clearAccessCode();
    return false;
  }
};
