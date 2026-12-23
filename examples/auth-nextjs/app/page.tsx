"use client";

import { Protect, useAuth } from "@zaytra/auth/react";

export default function Home() {
  const { user, getToken } = useAuth();
  return (
    <main className="mx-auto max-w-2xl p-10">
      <Protect redirect>
        <h1 className="text-2xl font-semibold">Hello, {user?.firstName ?? user?.email}</h1>
        <button
          className="mt-4 text-sm underline"
          onClick={async () => {
            const token = await getToken();
            const response = await fetch("/api/me", {
              headers: { authorization: "Bearer " + token },
            });
            alert(JSON.stringify(await response.json()));
          }}
        >
          Call the protected API
        </button>
      </Protect>
    </main>
  );
}
