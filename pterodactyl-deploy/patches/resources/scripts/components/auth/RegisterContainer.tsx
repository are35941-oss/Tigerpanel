import React, { useEffect, useRef, useState } from 'react';
import { Link, RouteComponentProps } from 'react-router-dom';
import { Formik, FormikHelpers } from 'formik';
import { object, ref as yupRef, string } from 'yup';
import Reaptcha from 'reaptcha';
import tw from 'twin.macro';
import { useStoreState } from 'easy-peasy';
import LoginFormContainer from '@/components/auth/LoginFormContainer';
import Field from '@/components/elements/Field';
import Button from '@/components/elements/Button';
import useFlash from '@/plugins/useFlash';
import register, { getRegistrationStatus } from '@/api/auth/register';

interface Values {
    email: string;
    username: string;
    name_first: string;
    name_last: string;
    password: string;
    password_confirmation: string;
}

const RegisterContainer = ({ history }: RouteComponentProps) => {
    const ref = useRef<Reaptcha>(null);
    const [token, setToken] = useState('');
    const [requiresFirstOwner, setRequiresFirstOwner] = useState(false);

    const { clearFlashes, clearAndAddHttpError } = useFlash();
    const { enabled: recaptchaEnabled, siteKey } = useStoreState((state) => state.settings.data!.recaptcha);

    useEffect(() => {
        clearFlashes();
        getRegistrationStatus()
            .then(({ requires_first_owner }) => setRequiresFirstOwner(requires_first_owner))
            .catch(() => {
                // Non-blocking status hint
            });
    }, []);

    const onSubmit = (values: Values, { setSubmitting }: FormikHelpers<Values>) => {
        clearFlashes();

        if (recaptchaEnabled && !token) {
            ref.current!.execute().catch((error) => {
                console.error(error);
                setSubmitting(false);
                clearAndAddHttpError({ error });
            });
            return;
        }

        register({ ...values, recaptchaData: token })
            .then((response) => {
                if (response.complete) {
                    // Full reload hydrates authenticated user state and CSRF session cleanly
                    // @ts-expect-error this is valid
                    window.location = response.intended || '/';
                    return;
                }
                history.replace('/auth/login');
            })
            .catch((error) => {
                console.error(error);
                setToken('');
                if (ref.current) ref.current.reset();
                setSubmitting(false);
                clearAndAddHttpError({ error });
            });
    };

    return (
        <Formik
            onSubmit={onSubmit}
            initialValues={{
                email: '',
                username: '',
                name_first: '',
                name_last: '',
                password: '',
                password_confirmation: '',
            }}
            validationSchema={object().shape({
                name_first: string().trim().required('First name is required.').max(60),
                name_last: string().trim().required('Last name is required.').max(60),
                username: string()
                    .trim()
                    .required('A username must be provided.')
                    .min(3, 'Username must be at least 3 characters.')
                    .max(32, 'Username cannot exceed 32 characters.')
                    .matches(
                        /^[a-zA-Z0-9][a-zA-Z0-9_.-]*[a-zA-Z0-9]$/,
                        'Letters, numbers, dots, underscores, and hyphens only.'
                    ),
                email: string()
                    .trim()
                    .email('A valid email address must be provided.')
                    .required('An email address must be provided.'),
                password: string()
                    .required('Please enter a password.')
                    .min(8, 'Password must be at least 8 characters long.')
                    .matches(/[a-z]/, 'Password must contain at least one lowercase letter.')
                    .matches(/[A-Z]/, 'Password must contain at least one uppercase letter.')
                    .matches(/[0-9]/, 'Password must contain at least one number.'),
                password_confirmation: string()
                    .required('Please confirm your password.')
                    .oneOf([yupRef('password')], 'Passwords do not match.'),
            })}
        >
            {({ isSubmitting, setSubmitting, submitForm }) => (
                <LoginFormContainer title={'Create TigerCloud Panel Account'} css={tw`w-full flex`}>
                    {requiresFirstOwner && (
                        <div
                            css={tw`mb-5 p-3 rounded border text-xs leading-relaxed`}
                            style={{
                                backgroundColor: 'rgba(255, 215, 0, 0.08)',
                                borderColor: 'rgba(255, 215, 0, 0.45)',
                                color: '#FFD700',
                            }}
                        >
                            <strong>First-User Owner Setup:</strong> No accounts exist yet. This first
                            account will automatically be granted <strong>Root Admin (Owner)</strong> access.
                        </div>
                    )}

                    <div css={tw`grid grid-cols-1 sm:grid-cols-2 gap-4`}>
                        <Field
                            light
                            type={'text'}
                            label={'First Name'}
                            name={'name_first'}
                            disabled={isSubmitting}
                        />
                        <Field
                            light
                            type={'text'}
                            label={'Last Name'}
                            name={'name_last'}
                            disabled={isSubmitting}
                        />
                    </div>

                    <div css={tw`mt-4`}>
                        <Field
                            light
                            type={'text'}
                            label={'Username'}
                            name={'username'}
                            disabled={isSubmitting}
                        />
                    </div>

                    <div css={tw`mt-4`}>
                        <Field
                            light
                            type={'email'}
                            label={'Email Address'}
                            name={'email'}
                            disabled={isSubmitting}
                        />
                    </div>

                    <div css={tw`mt-4`}>
                        <Field
                            light
                            type={'password'}
                            label={'Password'}
                            name={'password'}
                            disabled={isSubmitting}
                        />
                    </div>

                    <div css={tw`mt-4`}>
                        <Field
                            light
                            type={'password'}
                            label={'Confirm Password'}
                            name={'password_confirmation'}
                            disabled={isSubmitting}
                        />
                    </div>

                    <div css={tw`mt-6`}>
                        <Button
                            type={'submit'}
                            size={'xlarge'}
                            isLoading={isSubmitting}
                            disabled={isSubmitting}
                        >
                            {requiresFirstOwner ? 'Register Owner Account' : 'Create Account'}
                        </Button>
                    </div>

                    {recaptchaEnabled && (
                        <Reaptcha
                            ref={ref}
                            size={'invisible'}
                            sitekey={siteKey || '_invalid_key'}
                            onVerify={(response) => {
                                setToken(response);
                                submitForm();
                            }}
                            onExpire={() => {
                                setSubmitting(false);
                                setToken('');
                            }}
                        />
                    )}

                    <div css={tw`mt-6 text-center`}>
                        <Link
                            to={'/auth/login'}
                            css={tw`text-xs text-neutral-500 tracking-wide no-underline uppercase hover:text-neutral-600`}
                        >
                            Already have an account? Sign in
                        </Link>
                    </div>
                </LoginFormContainer>
            )}
        </Formik>
    );
};

export default RegisterContainer;
