"""Full-covariance Gaussian HMM with an actual covariance floor in each M-step.

hmmlearn's min_covar is used at initialization but is not a spectral floor in
its full-covariance M-step. With zero covariance prior, eigenvalue clipping is
the constrained maximum-likelihood covariance update, not a score substitution.
"""
import numpy as np
from hmmlearn.hmm import GaussianHMM


def floor_covariance(covariance,floor):
    values,vectors=np.linalg.eigh((covariance+covariance.T)*.5)
    return (vectors*np.maximum(values,floor))@vectors.T


class FlooredGaussianHMM(GaussianHMM):
    def _init(self,X,lengths=None):
        super()._init(X,lengths)
        if self.covariance_type!='full' or np.any(np.asarray(self.covars_prior)!=0):
            raise ValueError('Floored ML implementation requires full covariance and zero covariance prior')
        self._covars_=np.asarray([floor_covariance(c,self.min_covar) for c in self._covars_])

    def _do_mstep(self,stats):
        super()._do_mstep(stats)
        if not np.isfinite(self._covars_).all():
            raise FloatingPointError('Non-finite full covariance after M-step')
        self._covars_=np.asarray([floor_covariance(c,self.min_covar) for c in self._covars_])
