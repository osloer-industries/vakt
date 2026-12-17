class Vakt < Formula
  desc "Secure MCP runtime — policy, audit, registry, multi-provider sync"
  homepage "https://github.com/tn819/vakt"
  version "0.12.1"

  on_macos do
    on_arm do
      url "https://github.com/tn819/vakt/releases/download/v0.12.1/vakt-0.12.1-darwin-arm64.tar.gz"
      sha256 "8e1df0fd57a7aab1d800226702ca84c02a20ff280cd68ea016277c1a44d5d1b6"
    end
  end

  on_linux do
    on_intel do
      url "https://github.com/tn819/vakt/releases/download/v0.12.1/vakt-0.12.1-linux-x86_64.tar.gz"
      sha256 "98608f594d35120c916ce56871f3bdcec9ba937fb1987898b4335ee7508d370c"
    end
  end

  def install
    bin.install "vakt"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/vakt --version")
  end
end
