class Vakt < Formula
  desc "Secure MCP runtime — policy, audit, registry, multi-provider sync"
  homepage "https://github.com/tn819/vakt"
  version "0.13.0"

  on_macos do
    on_arm do
      url "https://github.com/tn819/vakt/releases/download/v0.13.0/vakt-0.13.0-darwin-arm64.tar.gz"
      sha256 "a530a03168c462ad1289b7e6e42dfb17ad82cb14b17211335e0229906a27337c"
    end
  end

  on_linux do
    on_intel do
      url "https://github.com/tn819/vakt/releases/download/v0.13.0/vakt-0.13.0-linux-x86_64.tar.gz"
      sha256 "06ef92cf2e9a0d406555658b85e934b964ae0bdbf1c8f29e4ecc8b19a62533b6"
    end
  end

  def install
    bin.install "vakt"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/vakt --version")
  end
end
