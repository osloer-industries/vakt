class Vakt < Formula
  desc "Secure MCP runtime — policy, audit, registry, multi-provider sync"
  homepage "https://github.com/tn819/vakt"
  version "0.11.4"

  on_macos do
    on_arm do
      url "https://github.com/tn819/vakt/releases/download/v0.11.4/vakt-0.11.4-darwin-arm64.tar.gz"
      sha256 "f871117d30f16dc32090532e89f818955dfbdf0af46b25076365895856a75016"
    end
  end

  on_linux do
    on_intel do
      url "https://github.com/tn819/vakt/releases/download/v0.11.4/vakt-0.11.4-linux-x86_64.tar.gz"
      sha256 "dff27d4ebf33b417abc6260b153e36f761700ca96d9f7cc696723a0977653f40"
    end
  end

  def install
    bin.install "vakt"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/vakt --version")
  end
end
