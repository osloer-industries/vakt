class Vakt < Formula
  desc "Secure MCP runtime — policy, audit, registry, multi-provider sync"
  homepage "https://github.com/tn819/vakt"
  version "0.12.0"

  on_macos do
    on_arm do
      url "https://github.com/tn819/vakt/releases/download/v0.12.0/vakt-0.12.0-darwin-arm64.tar.gz"
      sha256 "c0f6c6e81f04196d3a5682445fa7b20b884921a5a63eb9a909802955ab7a7fea"
    end
  end

  on_linux do
    on_intel do
      url "https://github.com/tn819/vakt/releases/download/v0.12.0/vakt-0.12.0-linux-x86_64.tar.gz"
      sha256 "6fe13931d8f8f3fdeedc57b5144e7d00feaa342f594d0ccf3585f9982c81ba10"
    end
  end

  def install
    bin.install "vakt"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/vakt --version")
  end
end
