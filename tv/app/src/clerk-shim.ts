export function useClerk() {
  return {
    client: null as null | {
      signIn: {
        create: (params: unknown) => Promise<{ createdSessionId?: string }>;
      };
    },
    setActive: async (_params: unknown) => {},
  };
}

export function ClerkProvider({ children }: { children: React.ReactNode }) {
  return children as React.ReactElement;
}
