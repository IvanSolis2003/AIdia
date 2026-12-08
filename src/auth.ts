import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { registrarUsuario } from "@/lib/db";
import { esRutaPublica } from "@/lib/rutas";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: "jwt" },
  pages: { signIn: "/entrar", error: "/entrar" },
  callbacks: {
    authorized({ auth, request }) {
      return esRutaPublica(request.nextUrl.pathname) || Boolean(auth?.user?.id);
    },
    signIn({ profile }) {
      return Boolean(profile?.email && profile.email_verified);
    },
    async jwt({ token, profile }) {
      if (profile?.email) {
        const usuario = await registrarUsuario(profile.email.toLowerCase(), profile.name ?? null);
        token.userId = usuario.id;
      }
      return token;
    },
    session({ session, token }) {
      if (typeof token.userId === "string") session.user.id = token.userId;
      return session;
    },
  },
});
