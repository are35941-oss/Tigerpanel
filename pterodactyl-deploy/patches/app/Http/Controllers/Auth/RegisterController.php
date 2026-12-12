<?php

namespace Pterodactyl\Http\Controllers\Auth;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;
use Pterodactyl\Http\Controllers\Controller;
use Pterodactyl\Models\User;
use Ramsey\Uuid\Uuid;

class RegisterController extends Controller
{
    /**
     * Handle public user registration at POST /auth/register.
     *
     * CRITICAL OWNER RULE:
     * Inside a database transaction with a write lock, check if User::count() === 0.
     * - First user registered gets root_admin = true (Panel Owner / Full Admin).
     * - Every subsequent user gets root_admin = false by default.
     */
    public function register(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'string', 'email:rfc', 'max:191', 'unique:users,email'],
            'username' => [
                'required',
                'string',
                'min:3',
                'max:32',
                'regex:/^[a-zA-Z0-9][a-zA-Z0-9_.-]*[a-zA-Z0-9]$/',
                'unique:users,username',
            ],
            'name_first' => ['required', 'string', 'min:1', 'max:60'],
            'name_last' => ['required', 'string', 'min:1', 'max:60'],
            'password' => ['required', 'string', 'confirmed', Password::min(8)->mixedCase()->numbers()],
        ], [
            'username.regex' => 'Username may only contain letters, numbers, underscores, dots, and hyphens, and must start and end with an alphanumeric character.',
        ]);

        [$user, $isOwner] = DB::transaction(function () use ($validated): array {
            // Lock rows in users table to prevent a race condition on concurrent first-user registrations.
            $isFirstUser = User::query()->lockForUpdate()->count() === 0;

            $user = new User();
            $user->forceFill([
                'uuid' => Uuid::uuid4()->toString(),
                'external_id' => null,
                'username' => strtolower(trim($validated['username'])),
                'email' => strtolower(trim($validated['email'])),
                'name_first' => trim($validated['name_first']),
                'name_last' => trim($validated['name_last']),
                'password' => Hash::make($validated['password']),
                'language' => config('app.locale', 'en'),
                'root_admin' => $isFirstUser,
                'use_totp' => false,
            ]);
            $user->saveOrFail();

            return [$user, $isFirstUser];
        });

        Auth::guard()->login($user, true);
        $request->session()->regenerate();

        return new JsonResponse([
            'data' => [
                'complete' => true,
                'intended' => $isOwner ? '/admin' : '/',
                'is_owner' => $isOwner,
                'user' => $user->toVueObject(),
            ],
        ], 201);
    }

    /**
     * Public status endpoint indicating whether the panel still awaits its first Owner registration.
     */
    public function status(): JsonResponse
    {
        return new JsonResponse([
            'data' => [
                'requires_first_owner' => User::count() === 0,
            ],
        ]);
    }
}
