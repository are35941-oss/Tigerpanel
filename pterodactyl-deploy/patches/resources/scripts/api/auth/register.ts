import http from '@/api/http';

export interface RegisterResponse {
    complete: boolean;
    intended?: string;
    is_owner?: boolean;
}

export interface RegisterData {
    email: string;
    username: string;
    name_first: string;
    name_last: string;
    password: string;
    password_confirmation: string;
    recaptchaData?: string | null;
}

export const getRegistrationStatus = (): Promise<{ requires_first_owner: boolean }> => {
    return new Promise((resolve, reject) => {
        http.get('/auth/register/status')
            .then(({ data }) =>
                resolve({
                    requires_first_owner: Boolean(data?.data?.requires_first_owner),
                })
            )
            .catch(reject);
    });
};

export default ({
    email,
    username,
    name_first,
    name_last,
    password,
    password_confirmation,
    recaptchaData,
}: RegisterData): Promise<RegisterResponse> => {
    return new Promise((resolve, reject) => {
        http.get('/sanctum/csrf-cookie')
            .then(() =>
                http.post('/auth/register', {
                    email,
                    username,
                    name_first,
                    name_last,
                    password,
                    password_confirmation,
                    'g-recaptcha-response': recaptchaData,
                })
            )
            .then((response) => {
                if (!(response.data instanceof Object)) {
                    return reject(new Error('An unexpected error occurred while creating your account.'));
                }

                return resolve({
                    complete: Boolean(response.data.data?.complete),
                    intended: response.data.data?.intended || '/',
                    is_owner: Boolean(response.data.data?.is_owner),
                });
            })
            .catch(reject);
    });
};
