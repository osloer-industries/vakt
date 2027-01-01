class Vakt < Formula
  desc "Secure MCP runtime — policy, audit, registry, multi-provider sync"
  homepage "https://github.com/tn819/vakt"
  version "0.13.1"

  on_macos do
    on_arm do
      url "https://github.com/tn819/vakt/releases/download/v0.13.1/vakt-0.13.1-darwin-arm64.tar.gz"
      sha256 "720bd9ebb2e9c1f835b7d8b5b7a135a96e43075a80c58e075a33c9be5fa75f43"
    end
  end

  on_linux do
    on_intel do
      url "https://github.com/tn819/vakt/releases/download/v0.13.1/vakt-0.13.1-linux-x86_64.tar.gz"
      sha256 "7d592f187579618c27ecebe9c926908cc75f6a5959741b5aba5f3fe72b190a60"
    end
  end

  def install
    bin.install "vakt"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/vakt --version")
  end
end
