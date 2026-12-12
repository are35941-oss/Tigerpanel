<?php

use Illuminate\Support\Facades\Route;
use Pterodactyl\Http\Controllers\Auth;

/*
|--------------------------------------------------------------------------
| Authentication Routes — TigerCloud Panel (Pterodactyl Base)
|--------------------------------------------------------------------------
|
| Endpoint: /auth
| Enables public account registration at GET/POST /auth/register alongside
| standard Pterodactyl login, checkpoint (2FA), and password reset routes.
|
*/

// Login & SPA Authentication Views
Route::get('/login', [Auth\LoginController::class, 'index'])->name('auth.login');
Route::post('/login', [Auth\LoginController::class, 'login'])->middleware('recaptcha');
Route::post('/login/checkpoint', Auth\LoginCheckpointController::class)->name('auth.login-checkpoint');

// Public Registration (TigerCloud Panel)
Route::get('/register', [Auth\LoginController::class, 'index'])->name('auth.register');
Route::get('/register/status', [Auth\RegisterController::class, 'status'])->name('auth.register.status');
Route::post('/register', [Auth\RegisterController::class, 'register'])
    ->middleware(['recaptcha', 'throttle:authentication'])
    ->name('auth.register.submit');

// Forgot Password Routes
Route::post('/password', [Auth\ForgotPasswordController::class, 'sendResetLinkEmail'])
    ->name('auth.post.forgot-password')
    ->middleware('recaptcha');

// Password Reset Routes
Route::post('/password/reset', Auth\ResetPasswordController::class)->name('auth.reset-password');

// Catch-all for React SPA Auth Routes (e.g. /auth/password, /auth/login/checkpoint, /auth/register)
Route::get('/password', [Auth\LoginController::class, 'index'])->name('auth.forgot-password');
Route::get('/password/reset/{token}', [Auth\LoginController::class, 'index'])->name('auth.reset');
Route::get('/checkpoint', [Auth\LoginController::class, 'index']);

// Logout Route (Authenticated Users)
Route::post('/logout', [Auth\LoginController::class, 'logout'])
    ->withoutMiddleware('guest')
    ->middleware('auth')
    ->name('auth.logout');
