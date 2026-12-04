import { Component } from 'react';

import { isStaleBuildError, reloadOnceForStaleBuild } from '../utils/staleBuild';

export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error('Unhandled render error:', error);
    if (isStaleBuildError(error)) reloadOnceForStaleBuild();
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" style={{
        minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', gap: '1rem', padding: '1.5rem', textAlign: 'center',
        background: '#fdf6ec', color: '#57534e', fontFamily: 'system-ui, sans-serif',
      }}>
        <h1 style={{ fontFamily: 'Georgia, serif', color: '#78350f', fontSize: '1.4rem', margin: 0 }}>
          Something went wrong
        </h1>
        <p style={{ margin: 0, maxWidth: 320, lineHeight: 1.5 }}>
          The page hit an unexpected problem. Reloading usually fixes it.
        </p>
        <button
          onClick={() => window.location.reload()}
          style={{
            border: 'none', borderRadius: 10, padding: '0.7rem 1.4rem', color: 'white',
            fontWeight: 600, cursor: 'pointer', background: 'linear-gradient(135deg, #78350f, #d97706)',
          }}
        >
          Reload
        </button>
      </div>
    );
  }
}
