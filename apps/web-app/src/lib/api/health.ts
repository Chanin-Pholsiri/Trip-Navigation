export async function getApiHealth(): Promise<boolean> {
  const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

  if (!apiBaseUrl) {
    return false;
  }

  try {
    const response = await fetch(`${apiBaseUrl}/api/v1/health`, {
      method: "GET",
      cache: "no-store",
    });

    return response.ok;
  } catch (error) {
    console.error("Failed to connect API:", error);
    return false;
  }
}